import type { CommonPowerSyncDatabase } from '@powersync/common';

import { createRowIn } from './localData';
import { VERSION_COLUMN } from './rows';
import { KEPT_PENDING, KEPT_TABLE } from './schema';
import type { LocalTable, RejectedChange } from './types';
import { pendingSaves } from './upload';

/**
 * La constancia de lo que la API rechazó de un recurso que guarda sus rechazos
 * (`LocalTable.keepsRejections`). Un cambio rechazado sale de la cola y, al
 * bajar, el dispositivo recibe lo que quedó en el servidor: sin esta constancia,
 * una venta ya cobrada que la API no registró desaparecería del dispositivo.
 *
 * Vive en una tabla solo del dispositivo, y nada se borra de ella: cada
 * registro pasa de `pendiente` a `reintentado` o a `atendido`.
 */

const PENDING = KEPT_PENDING;
const RETRIED = 'reintentado';
const ATTENDED = 'atendido';

/** Con este código y el campo `id`, la API dice que ese registro ya existe. */
const INVALID_DATA = 'datos_invalidos';
const ID_FIELD = 'id';

/** Un rechazo guardado que nadie ha atendido. */
export interface KeptRejection {
  /** La constancia: con ella se reintenta o se da por atendido. */
  note: string;
  /** El registro rechazado. */
  id: string;
  /** Lo que se mandó a la API, completo. */
  payload: Readonly<Record<string, unknown>>;
  code: string;
  message: string;
  /** Datos del error, como los dos totales de una venta que ya no coincide. */
  data: Readonly<Record<string, unknown>>;
  rejectedAt: string;
}

/**
 * El dispositivo todavía tiene la copia local del registro rechazado: no ha
 * terminado de sincronizar y no se puede volver a guardar con el mismo id.
 */
export class StillSyncingError extends Error {}

function now(): string {
  return new Date().toISOString();
}

function parsed(text: unknown): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(String(text));
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** El registro ya bajó del servidor: trae la versión que solo pone la API. */
async function cameDown(
  db: Pick<CommonPowerSyncDatabase, 'getOptional'>,
  local: LocalTable,
  id: string,
): Promise<boolean> {
  const row = await db.getOptional(
    `SELECT id FROM "${local.table}" WHERE id = ? AND "${VERSION_COLUMN}" IS NOT NULL`,
    [id],
  );
  return row !== null;
}

/**
 * Un alta que la API rechaza porque ese id ya existe es el reenvío, con otra
 * llave, de un registro que ya tiene. Si además ya bajó al dispositivo, no hay
 * nada que atender: quedó registrado.
 */
function alreadyRegistered(
  db: CommonPowerSyncDatabase,
  local: LocalTable,
  change: RejectedChange,
): Promise<boolean> {
  const resent =
    change.sent?.action === 'create' &&
    change.code === INVALID_DATA &&
    change.sent.fields.includes(ID_FIELD);
  return resent ? cameDown(db, local, change.id) : Promise.resolve(false);
}

/**
 * Deja constancia de un rechazo. Devuelve si quedó algo por atender: un reenvío
 * de lo que la API ya registró no deja nada.
 */
export async function keepRejection(
  db: CommonPowerSyncDatabase,
  local: LocalTable,
  change: RejectedChange,
): Promise<boolean> {
  if (await alreadyRegistered(db, local, change)) {
    return false;
  }
  await db.execute(
    `INSERT INTO "${KEPT_TABLE}" (id, tabla, registro, carga, codigo, mensaje, datos, rechazado_en, estado) VALUES (uuid(), ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      local.table,
      change.id,
      JSON.stringify(change.sent?.payload ?? {}),
      change.code,
      change.message,
      JSON.stringify(change.sent?.data ?? {}),
      now(),
      PENDING,
    ],
  );
  return true;
}

interface KeptRow {
  id: string;
  registro: string;
  carga: string;
  codigo: string;
  mensaje: string;
  datos: string;
  rechazado_en: string;
}

/**
 * Los rechazos de un recurso que nadie ha atendido, del más antiguo al más
 * reciente. Uno cuyo registro ya bajó del servidor deja de estar por atender.
 */
export async function unattendedRejections(
  db: Pick<CommonPowerSyncDatabase, 'getAll'>,
  local: LocalTable,
): Promise<KeptRejection[]> {
  const rows = await db.getAll<KeptRow>(
    `SELECT id, registro, carga, codigo, mensaje, datos, rechazado_en FROM "${KEPT_TABLE}"
     WHERE tabla = ? AND estado = ?
       AND registro NOT IN (SELECT id FROM "${local.table}" WHERE "${VERSION_COLUMN}" IS NOT NULL)
     ORDER BY rechazado_en, id`,
    [local.table, PENDING],
  );
  return rows.map((row) => ({
    note: row.id,
    id: row.registro,
    payload: parsed(row.carga),
    code: row.codigo,
    message: row.mensaje,
    data: parsed(row.datos),
    rejectedAt: row.rechazado_en,
  }));
}

/** Cuántos rechazos siguen sin atender entre todos los recursos que los guardan. */
export async function countUnattended(
  db: Pick<CommonPowerSyncDatabase, 'getAll'>,
  tables: readonly LocalTable[],
): Promise<number> {
  let count = 0;
  for (const local of tables.filter((table) => table.keepsRejections)) {
    count += (await unattendedRejections(db, local)).length;
  }
  return count;
}

/**
 * Lo que una base tiene pendiente: los guardados que no han subido más los
 * rechazos que nadie ha atendido. Mientras haya algo, la base no se vacía.
 */
export async function pendingWork(
  db: CommonPowerSyncDatabase,
  tables: readonly LocalTable[],
): Promise<number> {
  return (await pendingSaves(db)) + (await countUnattended(db, tables));
}

async function resolve(
  db: Pick<CommonPowerSyncDatabase, 'execute'>,
  note: string,
  state: string,
): Promise<void> {
  await db.execute(
    `UPDATE "${KEPT_TABLE}" SET estado = ?, resuelto_en = ? WHERE id = ? AND estado = ?`,
    [state, now(), note, PENDING],
  );
}

/** Da un rechazo por atendido. La constancia se conserva con su nuevo estado. */
export function markAttended(db: CommonPowerSyncDatabase, note: string): Promise<void> {
  return resolve(db, note, ATTENDED);
}

/**
 * Vuelve a poner en la cola lo que se rechazó, con el mismo id y lo mismo que se
 * mandó: la cola le da una llave nueva. Sirve cuando ya se corrigió el motivo.
 * Si la API lo rechaza otra vez, queda una constancia nueva.
 */
export async function retryRejected(
  db: CommonPowerSyncDatabase,
  local: LocalTable,
  rejection: KeptRejection,
): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const leftover = await tx.getOptional(`SELECT id FROM "${local.table}" WHERE id = ?`, [
      rejection.id,
    ]);
    if (leftover !== null) {
      throw new StillSyncingError();
    }
    await createRowIn(tx, local, rejection.id, rejection.payload);
    await resolve(tx, rejection.note, RETRIED);
  });
}
