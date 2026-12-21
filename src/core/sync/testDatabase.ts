import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import type {
  CommonPowerSyncDatabase,
  CrudEntry,
  PowerSyncDBListener,
  SyncStatus,
} from '@powersync/common';

import type { OpenedDatabase } from './database.types';
import { buildSchema } from './schema';
import type { LocalTable } from './types';
import type { ReadLocal } from './upload';

/**
 * Solo para las pruebas: lo que la app usa de PowerSync, sobre un SQLite de
 * verdad en memoria (`node:sqlite`) con las tablas que arma `buildSchema`. Los
 * disparadores de PowerSync no corren aquí: la cola se llena a mano.
 */

type Params = readonly unknown[];
type SqlValue = string | number | null;

/** Lo que la app pasa a `connect`. */
export interface TestConnection {
  powerSyncEndpoint: string;
  authenticator: { resolveCredentials(): Promise<string> };
  upload: (options: { database: CommonPowerSyncDatabase }) => Promise<void>;
}

interface PendingTransaction {
  crud: CrudEntry[];
  complete: jest.Mock<Promise<void>, []>;
}

export class TestDatabase {
  private readonly sqlite = new DatabaseSync(':memory:');
  private readonly listeners = new Set<Partial<PowerSyncDBListener>>();
  private readonly pending: PendingTransaction[] = [];
  private lastTransaction = 0;
  /** Mientras exista, las lecturas esperan: así se ve qué hay en pantalla antes de que lleguen. */
  private gate: Promise<void> | null = null;

  closed = false;
  /** Si se borraron sus datos y su cola, como al cerrar sesión. */
  cleared = false;
  currentStatus = { connected: false } as SyncStatus;
  /** Cada llamada a `connect`, en orden. */
  readonly connections: TestConnection[] = [];
  /** Si se pone, `connect` falla con este error, como sin conexión. */
  connectError: Error | null = null;

  /** `label`: con qué nombre se abrió, para saber qué base expone la app. */
  constructor(
    tables: readonly LocalTable[],
    readonly label = '',
  ) {
    this.sqlite.function('uuid', () => randomUUID());
    for (const table of buildSchema(tables).tables) {
      const columns = table.columns.map((column) => `"${column.name}"`);
      this.sqlite.exec(
        `CREATE TABLE "${table.name}" (id TEXT PRIMARY KEY, ${[...columns, '_metadata'].join(', ')})`,
      );
    }
    // La cola de PowerSync: una fila por cambio, agrupadas por transacción.
    this.sqlite.exec('CREATE TABLE ps_crud (id INTEGER PRIMARY KEY, tx_id INTEGER, data TEXT)');
  }

  /** Detiene las lecturas hasta llamar a la función que devuelve. */
  holdReads(): () => void {
    let release = () => undefined as void;
    this.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return () => {
      this.gate = null;
      release();
    };
  }

  async getAll<T>(sql: string, params: Params = []): Promise<T[]> {
    await this.gate;
    return this.sqlite.prepare(sql).all(...(params as SqlValue[])) as T[];
  }

  async getOptional<T>(sql: string, params: Params = []): Promise<T | null> {
    await this.gate;
    return (this.sqlite.prepare(sql).get(...(params as SqlValue[])) as T | undefined) ?? null;
  }

  async get<T>(sql: string, params: Params = []): Promise<T> {
    const row = await this.getOptional<T>(sql, params);
    if (row === null) {
      throw new Error(`Sin resultados: ${sql}`);
    }
    return row;
  }

  async execute(sql: string, params: Params = []): Promise<{ rowsAffected: number }> {
    const result = this.sqlite.prepare(sql).run(...(params as SqlValue[]));
    return { rowsAffected: Number(result.changes) };
  }

  async writeTransaction<T>(callback: (tx: TestDatabase) => Promise<T>): Promise<T> {
    this.sqlite.exec('BEGIN');
    try {
      const result = await callback(this);
      this.sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  readonly read: ReadLocal = (sql, params) => this.getAll(sql, params);

  /** Lo que baja del servidor: se escribe directo, sin pasar por la cola. */
  seed(table: string, row: Record<string, SqlValue>): void {
    const columns = Object.keys(row);
    this.sqlite
      .prepare(
        `INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(', ')}) VALUES (${columns
          .map(() => '?')
          .join(', ')})`,
      )
      .run(...Object.values(row));
  }

  // --- Lo que la app usa de PowerSync ---

  /** Volver a abrir el mismo archivo conserva sus datos y su cola, como en PowerSync. */
  async init(): Promise<void> {
    this.closed = false;
  }

  /**
   * Lo que entrega `openDatabase`: la base ya iniciada. Con `remove`, se comporta
   * como una base cifrada al cerrar sesión.
   */
  async opened(remove?: () => Promise<void>): Promise<OpenedDatabase> {
    await this.init();
    return remove
      ? { status: 'ready', database: this.powerSync, remove }
      : { status: 'ready', database: this.powerSync };
  }

  async close(): Promise<void> {
    this.closed = true;
  }

  async disconnectAndClear(): Promise<void> {
    this.cleared = true;
  }

  async connect(options: TestConnection): Promise<void> {
    this.connections.push(options);
    if (this.connectError) {
      throw this.connectError;
    }
  }

  async getClientId(): Promise<string> {
    return 'cliente-1';
  }

  onChange(): () => void {
    return () => undefined;
  }

  registerListener(listener: Partial<PowerSyncDBListener>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Simula un cambio de estado de la conexión. */
  emitStatus(status: { connected: boolean }): void {
    this.currentStatus = status as SyncStatus;
    for (const listener of this.listeners) {
      listener.statusChanged?.(this.currentStatus);
    }
  }

  /** Agrega una transacción a la cola y devuelve con qué se marca como atendida. */
  enqueue(crud: CrudEntry[]): jest.Mock<Promise<void>, []> {
    this.lastTransaction += 1;
    const transaction = this.lastTransaction;
    for (const entry of crud) {
      this.sqlite
        .prepare('INSERT INTO ps_crud (tx_id, data) VALUES (?, ?)')
        .run(transaction, JSON.stringify(entry));
    }
    const complete = jest.fn(async () => {
      this.sqlite.prepare('DELETE FROM ps_crud WHERE tx_id = ?').run(transaction);
      this.pending.shift();
    });
    this.pending.push({ crud, complete });
    return complete;
  }

  async getNextCrudTransaction(): Promise<PendingTransaction | null> {
    return this.pending[0] ?? null;
  }

  get powerSync(): CommonPowerSyncDatabase {
    return this as unknown as CommonPowerSyncDatabase;
  }
}
