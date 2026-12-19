import type { CommonPowerSyncDatabase, CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';

import type { ApiClient, Schemas } from '@/core/api';
import { ApiError } from '@/core/api';

import { SessionChangedError } from './authenticator';
import { childPayload } from './localData';
import type { LocalRow } from './rows';
import { STATUS_ACTIVE, STATUS_COLUMN, STATUS_INACTIVE, toApiPayload } from './rows';
import type { LocalChild, LocalTable, RejectedChange } from './types';

/**
 * Sube la cola de cambios hechos sin conexión a `/sync/upload/`.
 *
 * PowerSync guarda cada INSERT o UPDATE local como una entrada con las columnas
 * en español. Aquí se agrupan por registro y se convierten en las operaciones
 * de la API, con los mismos campos que usa el formulario. Un producto viaja
 * completo, con sus presentaciones y sus impuestos, como lo recibe la API.
 */

export type SyncOperation = Schemas['UploadOperationRequest'];
type UploadResult = Schemas['UploadResult'];

const UPLOAD_PATH = '/sync/upload/';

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

function childOwners(tables: readonly LocalTable[]): Map<string, ChildOwner> {
  const owners = new Map<string, ChildOwner>();
  for (const root of tables) {
    for (const [field, child] of Object.entries(root.children ?? {})) {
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

function versionFrom(metadata: string | undefined): number | null {
  if (!metadata) {
    return null;
  }
  try {
    const parsed = JSON.parse(metadata) as { version?: unknown };
    return typeof parsed.version === 'number' ? parsed.version : null;
  } catch {
    return null;
  }
}

async function currentVersion(group: Group, read: ReadLocal): Promise<number | null> {
  const fromEntry = versionFrom(group.entry?.metadata);
  if (fromEntry !== null) {
    return fromEntry;
  }
  const [row] = await read(`SELECT version FROM "${group.root.table}" WHERE id = ?`, [group.id]);
  return typeof row?.version === 'number' ? row.version : null;
}

async function toOperation(
  group: Group,
  clientId: string,
  read: ReadLocal,
): Promise<SyncOperation | null> {
  const { root, entry } = group;
  if (entry?.op === UpdateType.DELETE) {
    // La app nunca borra: inactiva. Un borrado no tiene a dónde ir.
    return null;
  }
  const creates = entry?.op === UpdateType.PUT;
  const deactivates = !creates && entry?.data[STATUS_COLUMN] === STATUS_INACTIVE;
  const payload: Record<string, unknown> = entry ? toApiPayload(root.fields, entry.data) : {};
  const childFields = creates ? Object.keys(root.children ?? {}) : [...group.children];
  for (const field of childFields) {
    const child = root.children?.[field];
    if (child) {
      payload[field] = await childrenPayload(child, group.id, read);
    }
  }
  if (!creates) {
    payload.version = await currentVersion(group, read);
  }
  return {
    key: `${clientId}:${group.firstClientId}`,
    table: root.table,
    action: creates ? 'create' : deactivates ? 'deactivate' : 'update',
    id: group.id,
    payload: deactivates ? { version: payload.version } : payload,
  };
}

/** Las operaciones de `/sync/upload/` que corresponden a una transacción local. */
export async function buildOperations(
  entries: readonly CrudEntry[],
  tables: readonly LocalTable[],
  clientId: string,
  read: ReadLocal,
): Promise<SyncOperation[]> {
  const groups = await groupEntries(entries, tables, read);
  const operations = await Promise.all(groups.map((group) => toOperation(group, clientId, read)));
  return operations.filter((operation): operation is SyncOperation => operation !== null);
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

function rejectionOf(operation: SyncOperation, result: UploadResult): RejectedChange {
  const error = result.error ?? {};
  return {
    table: operation.table,
    id: operation.id,
    code: typeof error.code === 'string' ? error.code : 'error',
    message: typeof error.message === 'string' ? error.message : '',
  };
}

/**
 * Sube lo pendiente, transacción por transacción y en orden. Lo rechazado se
 * informa y se da por atendido: al bajar, el dispositivo recibe lo que quedó
 * en el servidor.
 *
 * Justo antes de cada envío se confirma que la sesión sigue siendo del dueño
 * de la base (`ownsSession`): si cambió de negocio, nada sale con el token
 * nuevo y la transacción sigue en la cola, sin darse por atendida.
 */
export async function uploadPending(
  database: CommonPowerSyncDatabase,
  api: ApiClient,
  tables: readonly LocalTable[],
  onRejected: (change: RejectedChange) => void,
  ownsSession: () => boolean = () => true,
): Promise<void> {
  const clientId = await database.getClientId();
  const read: ReadLocal = (sql, params) => database.getAll<LocalRow>(sql, params);
  for (;;) {
    const transaction = await database.getNextCrudTransaction();
    if (!transaction) {
      return;
    }
    const operations = await buildOperations(transaction.crud, tables, clientId, read);
    if (operations.length > 0) {
      // Sin espera entre la revisión y el envío: el cliente toma el token en el
      // mismo instante, y la sesión cambia token y negocio a la vez.
      if (!ownsSession()) {
        throw new SessionChangedError();
      }
      const results = await send(api, operations, ownsSession);
      results.forEach((result, index) => {
        if (result.status === 'rejected' && operations[index]) {
          onRejected(rejectionOf(operations[index], result));
        }
      });
    }
    await transaction.complete();
  }
}
