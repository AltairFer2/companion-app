import type { CommonPowerSyncDatabase, CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';

import type { ApiClient, Schemas } from '@/core/api';
import { ApiError } from '@/core/api';

import { SessionChangedError } from './authenticator';
import { childPayload } from './localData';
import type { LocalRow } from './rows';
import {
  STATUS_ACTIVE,
  STATUS_COLUMN,
  STATUS_INACTIVE,
  toApiPayload,
  toWriteOnlyPayload,
} from './rows';
import { ACCEPTED_TABLE, SENT_TABLE } from './schema';
import type { LocalChild, LocalTable, RejectedChange, RejectedOperation } from './types';

/**
 * Sube la cola de cambios hechos sin conexión a `/sync/upload/`.
 *
 * PowerSync guarda cada INSERT o UPDATE local como una entrada con las columnas
 * en español. Aquí se agrupan por registro y se convierten en las operaciones
 * de la API, con los mismos campos que usa el formulario. Un producto viaja
 * completo, con sus presentaciones y sus impuestos, como lo recibe la API.
 *
 * Varios guardados sin conexión del mismo registro capturan la misma versión. La
 * API sube la versión exactamente una vez por cambio aceptado, así que, cuando
 * acepta uno, el siguiente de esa cadena sale con la versión que mandó el
 * anterior más uno. Eso se apunta en la base local y sobrevive a cerrar la app.
 * Nunca se toma la versión vigente del servidor: si otro dispositivo cambió el
 * registro entre los dos envíos, el servidor va más adelante y el conflicto sale.
 *
 * Un registro dado de alta en el dispositivo no tiene versión hasta que baja la
 * del servidor. La cadena empieza entonces en el alta que la API aceptó: lo que
 * se guarde antes de recibirla sale con la versión en que la API deja un alta.
 */

export type SyncOperation = Schemas['UploadOperationRequest'];
type UploadResult = Schemas['UploadResult'];

const UPLOAD_PATH = '/sync/upload/';

/**
 * La versión con que la API deja un registro recién creado. La pone la base al
 * insertarlo, y ningún alta que sube la app vuelve a guardar el registro.
 */
const INITIAL_VERSION = 1;

/**
 * Motivo de aviso que pone la app, no la API: una inactivación que no salió porque
 * el dispositivo no tenía una versión comprobada del registro.
 */
export const UNVERIFIED_VERSION = 'version_sin_comprobar';

/** Lee filas de la base local. */
export type ReadLocal = (sql: string, params: unknown[]) => Promise<LocalRow[]>;

interface ChildOwner {
  root: LocalTable;
  field: string;
  child: LocalChild;
}

interface Group {
  root: LocalTable;
  id: string;
  /** Cambios del propio registro, ya juntos, en el orden en que se hicieron. */
  entry?: { op: UpdateType; data: Record<string, unknown>; metadata?: string };
  /** Campos con hijas que cambiaron: se mandan completos. */
  children: Set<string>;
  /** La primera entrada del grupo: con ella se arma la llave de idempotencia. */
  firstClientId: number;
}

/** Las hijas que la app captura. Las que pone solo el servidor no suben nunca. */
function capturedChildren(root: LocalTable): [string, LocalChild][] {
  return Object.entries(root.children ?? {}).filter(
    ([, child]) => child.kind === 'ids' || !child.serverOnly,
  );
}

function childOwners(tables: readonly LocalTable[]): Map<string, ChildOwner> {
  const owners = new Map<string, ChildOwner>();
  for (const root of tables) {
    for (const [field, child] of capturedChildren(root)) {
      owners.set(child.table, { root, field, child });
    }
  }
  return owners;
}

function merge(group: Group, entry: CrudEntry): void {
  const data = entry.opData ?? {};
  if (!group.entry) {
    group.entry = { op: entry.op, data: { ...data }, metadata: entry.metadata };
    return;
  }
  // Un registro creado y luego cambiado en la misma transacción sigue siendo un alta.
  group.entry.data = { ...group.entry.data, ...data };
  group.entry.metadata ??= entry.metadata;
}

async function parentOf(owner: ChildOwner, entry: CrudEntry, read: ReadLocal): Promise<string> {
  const fromEntry = entry.opData?.[owner.child.parentColumn];
  if (typeof fromEntry === 'string') {
    return fromEntry;
  }
  const [row] = await read(
    `SELECT "${owner.child.parentColumn}" AS parent FROM "${owner.child.table}" WHERE id = ?`,
    [entry.id],
  );
  return String(row?.parent ?? '');
}

/** Agrupa las entradas por el registro que cambiaron, en orden. */
async function groupEntries(
  entries: readonly CrudEntry[],
  tables: readonly LocalTable[],
  read: ReadLocal,
): Promise<Group[]> {
  const roots = new Map(tables.map((local) => [local.table, local]));
  const owners = childOwners(tables);
  const groups = new Map<string, Group>();
  const groupOf = (root: LocalTable, id: string, clientId: number): Group => {
    const key = `${root.table}:${id}`;
    const existing = groups.get(key);
    if (existing) {
      return existing;
    }
    const created: Group = { root, id, children: new Set(), firstClientId: clientId };
    groups.set(key, created);
    return created;
  };
  for (const entry of entries) {
    const root = roots.get(entry.table);
    if (root) {
      merge(groupOf(root, entry.id, entry.clientId), entry);
      continue;
    }
    const owner = owners.get(entry.table);
    if (owner) {
      const parentId = await parentOf(owner, entry, read);
      groupOf(owner.root, parentId, entry.clientId).children.add(owner.field);
    }
    // Una tabla que ningún recurso declara no se escribe desde la app.
  }
  return [...groups.values()];
}

async function childrenPayload(
  child: LocalChild,
  parentId: string,
  read: ReadLocal,
): Promise<unknown[]> {
  const rows = await read(
    `SELECT * FROM "${child.table}" WHERE "${child.parentColumn}" = ? AND "${STATUS_COLUMN}" = ? ORDER BY id`,
    [parentId, STATUS_ACTIVE],
  );
  return rows.map((row) => childPayload(child, row));
}

/**
 * La versión que la app apuntó al guardar: un número, `null` si la fila aún no
 * tenía (nació aquí y no ha bajado la del servidor) o `undefined` si la entrada
 * no lo dice.
 */
function versionFrom(metadata: string | undefined): number | null | undefined {
  if (!metadata) {
    return undefined;
  }
  try {
    const { version } = JSON.parse(metadata) as { version?: unknown };
    return typeof version === 'number' || version === null ? version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * La versión que conocía la app al guardar. Si la entrada no lo dice (solo
 * cambiaron hijas, o no trae metadatos), es la de la fila. Si dice que no había,
 * no se toma la de la fila: pudo bajar después con el cambio de otro dispositivo,
 * y mandarla lo pisaría sin conflicto.
 */
async function capturedVersion(group: Group, read: ReadLocal): Promise<number | null> {
  const fromEntry = versionFrom(group.entry?.metadata);
  if (fromEntry !== undefined) {
    return fromEntry;
  }
  const [row] = await read(`SELECT version FROM "${group.root.table}" WHERE id = ?`, [group.id]);
  return typeof row?.version === 'number' ? row.version : null;
}

const CHAIN_SEPARATOR = ':';

function chainId(table: string, id: string): string {
  return `${table}${CHAIN_SEPARATOR}${id}`;
}

/** Un registro cuyo último guardado aceptó la API, con la versión que se mandó. */
export interface AcceptedVersion {
  table: string;
  id: string;
  sent: number;
}

/** Lo que la API le aceptó a esta base, por registro. */
export async function acceptedVersions(
  database: CommonPowerSyncDatabase,
): Promise<AcceptedVersion[]> {
  const rows = await database.getAll<{ id: string; version_enviada: number }>(
    `SELECT id, version_enviada FROM "${ACCEPTED_TABLE}"`,
  );
  return rows.map(({ id, version_enviada: sent }) => {
    const cut = id.indexOf(CHAIN_SEPARATOR);
    return { table: id.slice(0, cut), id: id.slice(cut + CHAIN_SEPARATOR.length), sent };
  });
}

/**
 * Cuántos guardados quedan sin subir. Se cuentan transacciones, no filas de la
 * cola: guardar un producto con su presentación es un cambio, aunque sean dos filas.
 */
export async function pendingSaves(database: CommonPowerSyncDatabase): Promise<number> {
  const { count } = await database.get<{ count: number }>(
    'SELECT count(DISTINCT tx_id) AS count FROM ps_crud',
  );
  return count;
}

/**
 * Si la API ya aceptó un guardado de este dispositivo hecho sobre la misma versión,
 * ese guardado la subió exactamente una vez: este sale con la que mandó más uno.
 * Sin versión capturada (el registro nació aquí y aún no baja), el guardado
 * anterior es su alta. Si la API no ha aceptado ninguno, sale lo capturado.
 */
async function versionToSend(
  table: string,
  id: string,
  captured: number | null,
  read: ReadLocal,
): Promise<number | null> {
  const [accepted] = await read(
    `SELECT version_enviada FROM "${ACCEPTED_TABLE}" WHERE id = ? AND version_capturada IS ?`,
    [chainId(table, id), captured],
  );
  return typeof accepted?.version_enviada === 'number' ? accepted.version_enviada + 1 : captured;
}

/**
 * La versión que cuenta como mandada en un envío aceptado, o `null` si no deja
 * cadena. Un alta no manda versión: se apunta la anterior a la inicial, y así lo
 * siguiente que se guarde de ese registro sale con la inicial.
 */
function chainedVersion(operation: SyncOperation): number | null {
  if (operation.action === 'create') {
    return INITIAL_VERSION - 1;
  }
  const sent = operation.payload?.version;
  return typeof sent === 'number' ? sent : null;
}

/** Una operación lista para mandarse, con la versión que se capturó al guardar. */
interface Planned {
  operation: SyncOperation;
  captured: number | null;
}

async function toOperation(
  group: Group,
  clientId: string,
  read: ReadLocal,
): Promise<Planned | null> {
  const { root, entry } = group;
  if (entry?.op === UpdateType.DELETE) {
    // La app nunca borra: inactiva. Un borrado no tiene a dónde ir.
    return null;
  }
  const creates = entry?.op === UpdateType.PUT;
  const deactivates = !creates && entry?.data[STATUS_COLUMN] === STATUS_INACTIVE;
  const payload: Record<string, unknown> = entry
    ? {
        ...toApiPayload(root.fields, entry.data),
        ...toWriteOnlyPayload(root.writeOnly, entry.data),
      }
    : {};
  for (const [field, child] of capturedChildren(root)) {
    if (creates || group.children.has(field)) {
      payload[field] = await childrenPayload(child, group.id, read);
    }
  }
  const captured = creates ? null : await capturedVersion(group, read);
  if (!creates) {
    payload.version = await versionToSend(root.table, group.id, captured, read);
  }
  return {
    operation: {
      key: `${clientId}:${group.firstClientId}`,
      table: root.table,
      action: creates ? 'create' : deactivates ? 'deactivate' : 'update',
      id: group.id,
      payload: deactivates ? { version: payload.version } : payload,
    },
    captured,
  };
}

/** Lo que sale de una transacción y lo que se queda sin mandar. */
interface Plan {
  planned: Planned[];
  withheld: SyncOperation[];
}

/**
 * La API inactiva sin comprobar nada cuando no recibe versión, para los clientes
 * que no la mandan. Aquí eso pisaría lo que otro dispositivo haya cambiado, así
 * que una inactivación sin versión no sale: se avisa y la persona la repite sobre
 * el registro vigente.
 */
function isUnverified({ operation }: Planned): boolean {
  return operation.action === 'deactivate' && typeof operation.payload?.version !== 'number';
}

function withoutUnverified(all: readonly Planned[]): Plan {
  return {
    planned: all.filter((item) => !isUnverified(item)),
    withheld: all.filter(isUnverified).map((item) => item.operation),
  };
}

async function planOperations(
  entries: readonly CrudEntry[],
  tables: readonly LocalTable[],
  clientId: string,
  read: ReadLocal,
): Promise<Plan> {
  const groups = await groupEntries(entries, tables, read);
  const built = await Promise.all(groups.map((group) => toOperation(group, clientId, read)));
  return withoutUnverified(built.filter((item): item is Planned => item !== null));
}

/** Las operaciones de `/sync/upload/` que corresponden a una transacción local. */
export async function buildOperations(
  entries: readonly CrudEntry[],
  tables: readonly LocalTable[],
  clientId: string,
  read: ReadLocal,
): Promise<SyncOperation[]> {
  const { planned } = await planOperations(entries, tables, clientId, read);
  return planned.map((item) => item.operation);
}

/**
 * Un rechazo de la petición entera (datos que la API no entiende) no se arregla
 * reintentando: se da por atendido para no detener la cola. La red caída, una
 * sesión vencida o una falla del servidor sí se reintentan.
 */
function isPermanent(error: unknown): boolean {
  const retryable = [401, 408, 429];
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    !retryable.includes(error.status)
  );
}

async function send(
  api: ApiClient,
  operations: SyncOperation[],
  ownsSession: () => boolean,
): Promise<UploadResult[]> {
  try {
    const response = await api.post<Schemas['UploadResponse']>(
      UPLOAD_PATH,
      { operations },
      { retryIf: ownsSession },
    );
    return response.results;
  } catch (error) {
    if (!isPermanent(error)) {
      throw error;
    }
    const failure = error as ApiError;
    return operations.map((operation) => ({
      key: operation.key,
      id: operation.id,
      status: 'rejected',
      error: { code: failure.code, message: failure.message },
    }));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sentOf(operation: SyncOperation, error: Record<string, unknown>): RejectedOperation {
  return {
    action: operation.action,
    payload: operation.payload ?? {},
    fields: isRecord(error.fields) ? Object.keys(error.fields) : [],
    data: isRecord(error.data) ? error.data : {},
  };
}

function rejectionOf(operation: SyncOperation, result: UploadResult): RejectedChange {
  const error = result.error ?? {};
  return {
    table: operation.table,
    id: operation.id,
    code: typeof error.code === 'string' ? error.code : 'error',
    message: typeof error.message === 'string' ? error.message : '',
    sent: sentOf(operation, error),
  };
}

/** La transacción se reconoce por su primera entrada: PowerSync nunca repite ese número. */
function sentId(crud: readonly CrudEntry[]): string {
  return String(crud[0]?.clientId ?? '');
}

/**
 * Las operaciones de la transacción. Si ya se mandaron una vez, se repiten tal
 * cual: la llave y el contenido no cambian aunque después cambien las filas
 * locales o se acepten otros guardados. Si no, se arman y se guardan antes de
 * mandarlas; lo que se queda sin mandar no se guarda.
 *
 * La excepción es una inactivación sin versión que dejó preparada una versión
 * anterior de la app: no se repite. Si la API ya la había aplicado, al bajar llega
 * así; si no, la persona la repite sobre el registro vigente.
 */
async function operationsToSend(
  database: CommonPowerSyncDatabase,
  crud: readonly CrudEntry[],
  tables: readonly LocalTable[],
  clientId: string,
  read: ReadLocal,
): Promise<Plan> {
  const id = sentId(crud);
  const [sent] = await read(
    `SELECT operaciones, versiones_capturadas FROM "${SENT_TABLE}" WHERE id = ?`,
    [id],
  );
  if (typeof sent?.operaciones === 'string' && typeof sent.versiones_capturadas === 'string') {
    const operations = JSON.parse(sent.operaciones) as SyncOperation[];
    const captured = JSON.parse(sent.versiones_capturadas) as (number | null)[];
    return withoutUnverified(
      operations.map((operation, index) => ({ operation, captured: captured[index] ?? null })),
    );
  }
  const plan = await planOperations(crud, tables, clientId, read);
  const { planned } = plan;
  if (planned.length > 0) {
    await database.execute(
      `INSERT INTO "${SENT_TABLE}" (id, operaciones, versiones_capturadas) VALUES (?, ?, ?)`,
      [
        id,
        JSON.stringify(planned.map((item) => item.operation)),
        JSON.stringify(planned.map((item) => item.captured)),
      ],
    );
  }
  return plan;
}

/**
 * Apunta, por registro, lo que la API aceptó: la versión capturada y la mandada.
 * Un rechazo no apunta nada, así que nunca hace avanzar la versión ni, si era un
 * alta, empieza la cadena.
 */
async function rememberAccepted(
  database: CommonPowerSyncDatabase,
  planned: readonly Planned[],
  results: readonly UploadResult[],
): Promise<void> {
  const accepted = planned
    .filter((_item, index) => results[index]?.status === 'accepted')
    .map(({ operation, captured }) => ({ operation, captured, sent: chainedVersion(operation) }))
    .filter(({ sent }) => sent !== null);
  if (accepted.length === 0) {
    return;
  }
  await database.writeTransaction(async (tx) => {
    for (const { operation, captured, sent } of accepted) {
      const id = chainId(operation.table, operation.id);
      await tx.execute(`DELETE FROM "${ACCEPTED_TABLE}" WHERE id = ?`, [id]);
      await tx.execute(
        `INSERT INTO "${ACCEPTED_TABLE}" (id, version_capturada, version_enviada) VALUES (?, ?, ?)`,
        [id, captured, sent],
      );
    }
  });
}

/**
 * Sube lo pendiente, transacción por transacción y en orden. Lo rechazado se
 * informa y se da por atendido: al bajar, el dispositivo recibe lo que quedó
 * en el servidor. Lo mismo lo que la app no mandó por no tener versión comprobada.
 * La transacción no se da por atendida hasta que `onRejected` termina: quien
 * anota el rechazo en el dispositivo lo deja escrito antes.
 *
 * Justo antes de cada envío se confirma que la sesión sigue siendo del dueño
 * de la base (`ownsSession`): si cambió de negocio, nada sale con el token
 * nuevo y la transacción sigue en la cola, sin darse por atendida.
 *
 * Si la app se cierra a la mitad (incluso con la API ya habiendo aceptado), al
 * volver se repite el mismo envío y la API lo reconoce por su llave.
 */
export async function uploadPending(
  database: CommonPowerSyncDatabase,
  api: ApiClient,
  tables: readonly LocalTable[],
  onRejected: (change: RejectedChange) => void | Promise<void>,
  ownsSession: () => boolean = () => true,
): Promise<void> {
  const clientId = await database.getClientId();
  const read: ReadLocal = (sql, params) => database.getAll<LocalRow>(sql, params);
  for (;;) {
    const transaction = await database.getNextCrudTransaction();
    if (!transaction) {
      // Con la cola vacía no queda envío que repetir.
      await database.execute(`DELETE FROM "${SENT_TABLE}"`);
      return;
    }
    const { planned, withheld } = await operationsToSend(
      database,
      transaction.crud,
      tables,
      clientId,
      read,
    );
    if (planned.length > 0) {
      // Sin espera entre la revisión y el envío: el cliente toma el token en el
      // mismo instante, y la sesión cambia token y negocio a la vez.
      if (!ownsSession()) {
        throw new SessionChangedError();
      }
      const operations = planned.map((item) => item.operation);
      const results = await send(api, operations, ownsSession);
      await rememberAccepted(database, planned, results);
      for (const [index, result] of results.entries()) {
        if (result.status === 'rejected' && operations[index]) {
          await onRejected(rejectionOf(operations[index], result));
        }
      }
    }
    for (const { table, id } of withheld) {
      await onRejected({ table, id, code: UNVERIFIED_VERSION, message: '' });
    }
    await transaction.complete();
    await database.execute(`DELETE FROM "${SENT_TABLE}" WHERE id = ?`, [sentId(transaction.crud)]);
  }
}
