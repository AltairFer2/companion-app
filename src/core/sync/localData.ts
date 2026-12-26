import type { CommonPowerSyncDatabase, DBGetUtils, LockContext } from '@powersync/common';

import type { Page } from '@/core/api';

import type { LocalRow } from './rows';
import {
  fromLocalRow,
  STATUS_ACTIVE,
  STATUS_COLUMN,
  STATUS_INACTIVE,
  toApiPayload,
  toLocalColumns,
  toWriteOnlyColumns,
  VERSION_COLUMN,
} from './rows';
import { KEPT_PENDING, KEPT_TABLE } from './schema';
import type { LocalChild, LocalColumn, LocalFields, LocalLookup, LocalTable } from './types';
import { SYNC_FILTER, SYNC_PENDING, SYNC_REJECTED } from './types';

/**
 * Lecturas y escrituras de un recurso en la base local, con la misma forma que
 * la API. Escribir aquí no habla con nadie: PowerSync guarda el cambio en su
 * cola y lo sube cuando hay conexión.
 *
 * Los nombres de tabla y columna salen de la configuración de cada recurso,
 * nunca de lo que captura la persona; los valores siempre van como parámetros.
 */

/** Columna que PowerSync guarda con cada cambio: aquí, la versión que la app conocía. */
export const METADATA_COLUMN = '_metadata';

export interface PageQuery {
  page: number;
  pageSize: number;
  search?: string;
  filters?: Readonly<Record<string, string>>;
}

type Row = Record<string, unknown>;

function quoted(identifier: string): string {
  return `"${identifier}"`;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

interface Condition {
  sql: string;
  params: unknown[];
}

/**
 * Cómo se compara lo buscado con un campo de `LocalTable.search`: con su columna
 * o, si es de una hija (`variants.sku`), con las filas activas de la hija.
 */
function searchCondition(local: LocalTable, field: string, pattern: string): Condition | null {
  const [name, childField] = field.split('.');
  if (childField === undefined) {
    const column = readable(local)[name]?.column;
    return column ? { sql: `${quoted(column)} LIKE ?`, params: [pattern] } : null;
  }
  const child = local.children?.[name];
  const column = child?.kind === 'rows' ? readable(child)[childField]?.column : undefined;
  if (!child || !column) {
    return null;
  }
  return {
    sql: `id IN (SELECT ${quoted(child.parentColumn)} FROM ${quoted(child.table)} WHERE ${quoted(
      column,
    )} LIKE ? AND ${quoted(STATUS_COLUMN)} = ?)`,
    params: [pattern, STATUS_ACTIVE],
  };
}

/** Las columnas de lo capturado: los campos del registro y sus objetos de solo escritura. */
function capturedColumns(
  local: LocalTable,
  body: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    ...toLocalColumns(local.fields, body),
    ...toWriteOnlyColumns(local.writeOnly, body),
  };
}

/** Lo que se lee de una tabla: lo que se captura y lo que solo baja. */
function readable(local: { fields: LocalFields; readOnly?: LocalFields }): LocalFields {
  return { ...local.readOnly, ...local.fields };
}

/** El valor de un filtro llega como texto: se compara con el tipo de su columna. */
function filterValue(column: LocalColumn, value: string): unknown {
  return column.type === 'integer' ? Number(value) : value;
}

/**
 * Lo que nació en el dispositivo y no ha bajado del servidor (`SYNC_FILTER`):
 * lo que espera subir o lo que la API rechazó y nadie ha atendido.
 */
function syncCondition(local: LocalTable, value: string): Condition | null {
  if (value !== SYNC_PENDING && value !== SYNC_REJECTED) {
    return null;
  }
  const membership = value === SYNC_REJECTED ? 'IN' : 'NOT IN';
  return {
    sql: `${quoted(VERSION_COLUMN)} IS NULL AND id ${membership} (SELECT registro FROM ${quoted(
      KEPT_TABLE,
    )} WHERE tabla = ? AND estado = ?)`,
    params: [local.table, KEPT_PENDING],
  };
}

function whereOf(local: LocalTable, query: PageQuery): Condition {
  const conditions = [`${quoted(STATUS_COLUMN)} = ?`];
  const params: unknown[] = [STATUS_ACTIVE];
  const search = query.search?.trim();
  const matches = search
    ? (local.search ?? []).flatMap((field) => searchCondition(local, field, `%${search}%`) ?? [])
    : [];
  if (matches.length > 0) {
    conditions.push(`(${matches.map((match) => match.sql).join(' OR ')})`);
    params.push(...matches.flatMap((match) => match.params));
  }
  const columns = readable(local);
  for (const [field, value] of Object.entries(query.filters ?? {})) {
    const column = columns[field];
    // Un filtro sin columna local no se puede aplicar aquí; la API tampoco lo pide sin valor.
    if (column && value !== '') {
      conditions.push(`${quoted(column.column)} = ?`);
      params.push(filterValue(column, value));
    }
    const sync = field === SYNC_FILTER ? syncCondition(local, value) : null;
    if (sync) {
      conditions.push(sync.sql);
      params.push(...sync.params);
    }
  }
  return { sql: conditions.join(' AND '), params };
}

/** Sin orden declarado, por id. El id desempata: dos páginas nunca repiten una fila. */
function orderOf(local: LocalTable): string {
  const column = local.order ? readable(local)[local.order.field]?.column : undefined;
  if (!local.order || !column) {
    return 'id';
  }
  const value = local.order.instant ? `julianday(${quoted(column)})` : quoted(column);
  return `${value} ${local.order.descending ? 'DESC' : 'ASC'}, id`;
}

/** Agrega a cada fila los datos de otras tablas que declara `lookups`. */
async function addLookups(
  db: DBGetUtils,
  lookups: Readonly<Record<string, LocalLookup>> | undefined,
  rows: readonly LocalRow[],
  results: readonly Row[],
): Promise<void> {
  for (const [field, lookup] of Object.entries(lookups ?? {})) {
    const values = await lookupValues(
      db,
      lookup.table,
      lookup.column,
      rows.map((row) => row[lookup.key]),
    );
    results.forEach((result, index) => {
      result[field] = values.get(String(rows[index][lookup.key])) ?? null;
    });
  }
}

async function childrenOf(
  db: DBGetUtils,
  child: LocalChild,
  parentIds: readonly unknown[],
): Promise<Map<unknown, unknown[]>> {
  const byParent = new Map<unknown, unknown[]>();
  if (parentIds.length === 0) {
    return byParent;
  }
  const rows = await db.getAll<LocalRow>(
    `SELECT * FROM ${quoted(child.table)} WHERE ${quoted(child.parentColumn)} IN (${placeholders(
      parentIds.length,
    )}) AND ${quoted(STATUS_COLUMN)} = ? ORDER BY id`,
    [...parentIds, STATUS_ACTIVE],
  );
  const items =
    child.kind === 'rows'
      ? rows.map((row) => fromLocalRow(child.fields, row, child.readOnly))
      : rows.map((row) => row[child.valueColumn]);
  if (child.kind === 'rows') {
    await addLookups(db, child.lookups, rows, items as Row[]);
  }
  rows.forEach((row, index) => {
    const siblings = byParent.get(row[child.parentColumn]) ?? [];
    siblings.push(items[index]);
    byParent.set(row[child.parentColumn], siblings);
  });
  return byParent;
}

/**
 * El valor de cada id. Se comparan como texto: el id de un catálogo es un número
 * en la columna que apunta a él y un texto en su propia tabla.
 */
async function lookupValues(
  db: DBGetUtils,
  table: string,
  column: string,
  ids: readonly unknown[],
): Promise<Map<string, unknown>> {
  const present = [
    ...new Set(ids.filter((id) => id !== null && id !== undefined).map((id) => String(id))),
  ];
  if (present.length === 0) {
    return new Map();
  }
  const rows = await db.getAll<LocalRow>(
    `SELECT id, ${quoted(column)} AS value FROM ${quoted(table)} WHERE id IN (${placeholders(
      present.length,
    )})`,
    present,
  );
  return new Map(rows.map((row) => [String(row.id), row.value]));
}

/**
 * De las filas que no han bajado del servidor, las que la API rechazó y nadie
 * ha atendido. Solo en un recurso que guarda sus rechazos (`keepsRejections`).
 */
async function rejectedIds(
  db: DBGetUtils,
  local: LocalTable,
  rows: readonly LocalRow[],
): Promise<Set<unknown>> {
  const unsynced = rows.filter((row) => row[VERSION_COLUMN] === null).map((row) => row.id);
  if (!local.keepsRejections || unsynced.length === 0) {
    return new Set();
  }
  const kept = await db.getAll<{ registro: string }>(
    `SELECT registro FROM ${quoted(KEPT_TABLE)} WHERE tabla = ? AND estado = ? AND registro IN (${placeholders(
      unsynced.length,
    )})`,
    [local.table, KEPT_PENDING, ...unsynced],
  );
  return new Set(kept.map((row) => row.registro));
}

/** Las filas con la forma de la API: con sus hijas, sus datos de otras tablas y sus derivados. */
async function toApiRows(db: DBGetUtils, local: LocalTable, rows: LocalRow[]): Promise<Row[]> {
  const results = rows.map((row) => fromLocalRow(local.fields, row, local.readOnly));
  const ids = rows.map((row) => row.id);
  const rejected = await rejectedIds(db, local, rows);
  results.forEach((result, index) => {
    if (rejected.has(ids[index])) {
      result.is_rejected = true;
    }
  });
  for (const [field, child] of Object.entries(local.children ?? {})) {
    const byParent = await childrenOf(db, child, ids);
    results.forEach((result, index) => {
      result[field] = byParent.get(ids[index]) ?? [];
    });
  }
  await addLookups(db, local.lookups, rows, results);
  for (const [field, derive] of Object.entries(local.derived ?? {})) {
    results.forEach((result) => {
      result[field] = derive(result);
    });
  }
  return results;
}

/** Una página de registros activos, como la entrega la API. */
export async function readPage<Result>(
  db: DBGetUtils,
  local: LocalTable,
  query: PageQuery,
): Promise<Page<Result>> {
  const where = whereOf(local, query);
  const table = quoted(local.table);
  const total = await db.get<{ total: number }>(
    `SELECT count(*) AS total FROM ${table} WHERE ${where.sql}`,
    where.params,
  );
  const offset = (query.page - 1) * query.pageSize;
  const rows = await db.getAll<LocalRow>(
    `SELECT * FROM ${table} WHERE ${where.sql} ORDER BY ${orderOf(local)} LIMIT ? OFFSET ?`,
    [...where.params, query.pageSize, offset],
  );
  const results = (await toApiRows(db, local, rows)) as Result[];
  const hasMore = offset + rows.length < total.total;
  // La lista solo pregunta si hay otra página; la dirección no se usa sin conexión.
  return { count: total.total, next: hasMore ? 'local' : null, results };
}

/** Un registro activo por su id, o `null` si no está en el dispositivo. */
export async function readRow<Result>(
  db: DBGetUtils,
  local: LocalTable,
  id: string,
): Promise<Result | null> {
  const row = await db.getOptional<LocalRow>(
    `SELECT * FROM ${quoted(local.table)} WHERE id = ? AND ${quoted(STATUS_COLUMN)} = ?`,
    [id, STATUS_ACTIVE],
  );
  if (!row) {
    return null;
  }
  const [result] = await toApiRows(db, local, [row]);
  return result as Result;
}

/** La versión con que el dispositivo tiene un registro, o `null` si no ha bajado. */
export async function readVersion(
  db: DBGetUtils,
  local: Pick<LocalTable, 'table'>,
  id: string,
): Promise<number | null> {
  const row = await db.getOptional<{ version: number | null }>(
    `SELECT ${quoted(VERSION_COLUMN)} AS version FROM ${quoted(local.table)} WHERE id = ?`,
    [id],
  );
  return row?.version ?? null;
}

export interface VersionWait {
  /** Cuánto se espera como máximo. */
  timeoutMs: number;
  /** Cada cuánto se vuelve a mirar. */
  intervalMs: number;
}

/**
 * Espera a que baje del servidor una versión del registro más nueva que la
 * conocida: lo que la API cambió por fuera de la cola, como cancelar una venta,
 * llega al dispositivo por sincronización. Devuelve si llegó antes del tope.
 */
export async function waitForNewerVersion(
  db: DBGetUtils,
  local: Pick<LocalTable, 'table'>,
  id: string,
  known: number | null,
  { timeoutMs, intervalMs }: VersionWait,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const version = await readVersion(db, local, id);
    if (version !== null && (known === null || version > known)) {
      return true;
    }
    if (Date.now() >= deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

/**
 * Los registros activos de un recurso que nacieron en este dispositivo y todavía
 * no bajan del servidor: no traen la versión, que solo pone la API.
 */
export async function readUnsyncedIds(db: DBGetUtils, local: LocalTable): Promise<string[]> {
  const rows = await db.getAll<{ id: string }>(
    `SELECT id FROM ${quoted(local.table)} WHERE ${quoted(VERSION_COLUMN)} IS NULL AND ${quoted(STATUS_COLUMN)} = ? ORDER BY id`,
    [STATUS_ACTIVE],
  );
  return rows.map((row) => row.id);
}

/** Identificador para un registro que nace en el dispositivo. */
export async function newId(tx: Pick<LockContext, 'get'>): Promise<string> {
  // PowerSync trae uuid() en su SQLite: la app genera la llave y la API la respeta.
  const row = await tx.get<{ id: string }>('SELECT uuid() AS id');
  return row.id;
}

async function insert(tx: LockContext, table: string, values: Row): Promise<void> {
  const columns = Object.keys(values);
  await tx.execute(
    `INSERT INTO ${quoted(table)} (${columns.map(quoted).join(', ')}) VALUES (${placeholders(
      columns.length,
    )})`,
    Object.values(values),
  );
}

async function update(tx: LockContext, table: string, id: string, values: Row): Promise<void> {
  const columns = Object.keys(values);
  if (columns.length === 0) {
    return;
  }
  await tx.execute(
    `UPDATE ${quoted(table)} SET ${columns.map((column) => `${quoted(column)} = ?`).join(', ')} WHERE id = ?`,
    [...Object.values(values), id],
  );
}

async function activeChildren(
  tx: LockContext,
  child: LocalChild,
  parentId: string,
): Promise<LocalRow[]> {
  return tx.getAll<LocalRow>(
    `SELECT * FROM ${quoted(child.table)} WHERE ${quoted(child.parentColumn)} = ? AND ${quoted(
      STATUS_COLUMN,
    )} = ?`,
    [parentId, STATUS_ACTIVE],
  );
}

/** Guarda la lista completa que capturó la persona: crea, cambia e inactiva lo que haga falta. */
async function saveChild(
  tx: LockContext,
  child: LocalChild,
  parentId: string,
  value: unknown,
): Promise<void> {
  const items = Array.isArray(value) ? value : [];
  const existing = await activeChildren(tx, child, parentId);
  const kept = new Set<unknown>();
  for (const item of items) {
    if (child.kind === 'ids') {
      const match = existing.find((row) => row[child.valueColumn] === item);
      if (match) {
        kept.add(match.id);
      } else {
        await insert(tx, child.table, {
          id: await newId(tx),
          [child.parentColumn]: parentId,
          [child.valueColumn]: item,
          [STATUS_COLUMN]: STATUS_ACTIVE,
        });
      }
      continue;
    }
    const data = item as Row;
    const columns = toLocalColumns(child.fields, data);
    const match = existing.find((row) => row.id === data.id);
    if (match) {
      kept.add(match.id);
      await update(tx, child.table, String(match.id), columns);
    } else {
      await insert(tx, child.table, {
        id: await newId(tx),
        ...columns,
        [child.parentColumn]: parentId,
        [STATUS_COLUMN]: STATUS_ACTIVE,
      });
    }
  }
  for (const row of existing) {
    if (!kept.has(row.id)) {
      await update(tx, child.table, String(row.id), { [STATUS_COLUMN]: STATUS_INACTIVE });
    }
  }
}

export interface LocalSave {
  /** Registro que se edita. Sin él, se crea uno nuevo. */
  id?: string;
  body: Readonly<Record<string, unknown>>;
}

/** Crea o cambia un registro en el dispositivo y devuelve su id. */
export async function saveRow(
  db: CommonPowerSyncDatabase,
  local: LocalTable,
  { id, body }: LocalSave,
): Promise<string> {
  return db.writeTransaction(async (tx) => {
    const current = id === undefined ? undefined : await readRow<Row>(tx, local, id);
    const prepared = local.prepare ? local.prepare(body, current ?? undefined) : body;
    const columns = capturedColumns(local, prepared);
    const recordId = id ?? (await newId(tx));
    if (id === undefined) {
      await insert(tx, local.table, { id: recordId, ...columns, [STATUS_COLUMN]: STATUS_ACTIVE });
    } else {
      // La versión que se tenía viaja con el cambio, aunque no cambie: así el
      // servidor sabe si otra persona lo cambió antes.
      const metadata = JSON.stringify({ version: current?.version ?? null });
      await update(tx, local.table, recordId, { ...columns, [METADATA_COLUMN]: metadata });
    }
    for (const [field, child] of Object.entries(local.children ?? {})) {
      if (field in prepared) {
        await saveChild(tx, child, recordId, prepared[field]);
      }
    }
    return recordId;
  });
}

const POSITION_DIGITS = 4;

/**
 * Da de alta un registro que ya trae su identificador, con sus hijas en el orden
 * capturado. Es para lo que solo se crea y nunca se edita, como una venta: su
 * identificador nace antes de guardarla, para que repetir el guardado no la
 * duplique.
 *
 * La API pone sus propios ids a las hijas de un registro así. Los de aquí solo
 * viven hasta que baja el registro del servidor: llevan la posición para que la
 * cola las mande en el orden en que se capturaron.
 */
export async function createRow(
  db: CommonPowerSyncDatabase,
  local: LocalTable,
  id: string,
  body: Readonly<Record<string, unknown>>,
): Promise<void> {
  await db.writeTransaction((tx) => createRowIn(tx, local, id, body));
}

/** `createRow` dentro de una transacción que ya está abierta. */
export async function createRowIn(
  tx: LockContext,
  local: LocalTable,
  id: string,
  body: Readonly<Record<string, unknown>>,
): Promise<void> {
  await insert(tx, local.table, {
    id,
    ...capturedColumns(local, body),
    [STATUS_COLUMN]: STATUS_ACTIVE,
  });
  for (const [field, child] of Object.entries(local.children ?? {})) {
    const items = Array.isArray(body[field]) ? (body[field] as Row[]) : [];
    for (const [index, item] of items.entries()) {
      const position = String(index).padStart(POSITION_DIGITS, '0');
      await insert(tx, child.table, {
        id: `${id}:${field}:${position}`,
        ...(child.kind === 'rows'
          ? toLocalColumns(child.fields, item)
          : { [child.valueColumn]: item }),
        [child.parentColumn]: id,
        [STATUS_COLUMN]: STATUS_ACTIVE,
      });
    }
  }
}

/** Inactiva un registro en el dispositivo. En la app nada se borra. */
export async function deactivateRow(
  db: CommonPowerSyncDatabase,
  local: LocalTable,
  id: string,
): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const current = await readRow<Row>(tx, local, id);
    const metadata = JSON.stringify({ version: current?.version ?? null });
    await update(tx, local.table, id, {
      [STATUS_COLUMN]: STATUS_INACTIVE,
      [METADATA_COLUMN]: metadata,
    });
  });
}

/** Los campos de la API de una fila hija, con su id, como los recibe la API dentro del padre. */
export function childPayload(child: LocalChild, row: LocalRow): unknown {
  return child.kind === 'rows'
    ? { id: row.id, ...toApiPayload(child.fields, row) }
    : row[child.valueColumn];
}
