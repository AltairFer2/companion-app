import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import type {
  CommonPowerSyncDatabase,
  CrudEntry,
  PowerSyncDBListener,
  SyncStatus,
} from '@powersync/common';
import { UpdateType } from '@powersync/common';

import type {
  EncryptedTarget,
  OpenDatabase,
  OpenedDatabase,
  TransitionMark,
} from './database.types';
import { buildSchema } from './schema';
import { chooseDatabase } from './transition';
import type { LocalTable } from './types';
import type { ReadLocal } from './upload';

/**
 * Solo para las pruebas: lo que la app usa de PowerSync, sobre un SQLite de
 * verdad en memoria (`node:sqlite`) con las tablas que arma `buildSchema`. Los
 * disparadores de PowerSync no corren aquí: la cola se llena a mano, o con
 * `tracksWrites`, que apunta lo que cada transacción de escritura cambió.
 */

type Params = readonly unknown[];
type SqlValue = string | number | null;

/** Lo que la app pasa a `connect`. */
export interface TestConnection {
  powerSyncEndpoint: string;
  authenticator: { resolveCredentials(): Promise<string> };
  upload: (options: { database: CommonPowerSyncDatabase }) => Promise<void>;
  checkpointMode?: string;
}

/** Lo que las pruebas deciden del estado de la conexión. */
interface TestStatus {
  connected: boolean;
  hasSynced: boolean;
  uploading: boolean;
  /** Operaciones bajadas: su avance es lo que cuenta como actividad de la descarga. */
  downloaded: number;
}

function toSyncStatus({ connected, hasSynced, uploading, downloaded }: TestStatus): SyncStatus {
  return {
    connected,
    hasSynced,
    dataFlowStatus: { uploading },
    downloadProgress: { downloadedOperations: downloaded },
  } as unknown as SyncStatus;
}

/** Una promesa que las pruebas sueltan cuando quieren. */
function gate(): { held: Promise<void>; release: () => void } {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release };
}

interface PendingTransaction {
  crud: CrudEntry[];
  complete: jest.Mock<Promise<void>, []>;
}

type TableRows = Map<string, Record<string, SqlValue>>;

/** Tablas que no pasan por la cola: las del dispositivo y la cola misma. */
const DEVICE_TABLE_PREFIX = 'local_';
const QUEUE_TABLE = 'ps_crud';
const METADATA = '_metadata';

/** Lo que vive en el archivo: lo comparten todas las instancias abiertas sobre él. */
interface TestFile {
  sqlite: DatabaseSync;
  pending: PendingTransaction[];
  lastTransaction: number;
  /** El número de la última entrada que `tracksWrites` puso en la cola. */
  lastEntry: number;
}

function createFile(tables: readonly LocalTable[]): TestFile {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.function('uuid', () => randomUUID());
  for (const table of buildSchema(tables).tables) {
    const columns = table.columns.map((column) => `"${column.name}"`);
    sqlite.exec(
      `CREATE TABLE "${table.name}" (id TEXT PRIMARY KEY, ${[...columns, '_metadata'].join(', ')})`,
    );
  }
  // La cola de PowerSync: una fila por cambio, agrupadas por transacción.
  sqlite.exec('CREATE TABLE ps_crud (id INTEGER PRIMARY KEY, tx_id INTEGER, data TEXT)');
  return { sqlite, pending: [], lastTransaction: 0, lastEntry: 0 };
}

export class TestDatabase {
  private readonly file: TestFile;
  private readonly listeners = new Set<Partial<PowerSyncDBListener>>();
  /** Mientras exista, las lecturas esperan: así se ve qué hay en pantalla antes de que lleguen. */
  private gate: Promise<void> | null = null;

  private status: TestStatus = {
    connected: false,
    hasSynced: false,
    uploading: false,
    downloaded: 0,
  };
  private disconnecting: Promise<void> | null = null;
  private readonly checkpointWaits: (() => void)[] = [];

  closed = false;
  /** Si se borraron sus datos y su cola, como al cerrar sesión. */
  cleared = false;
  currentStatus = toSyncStatus(this.status);
  /** Cada llamada a `connect`, en orden. */
  readonly connections: TestConnection[] = [];
  /** Si se pone, `connect` falla con este error, como sin conexión. */
  connectError: Error | null = null;
  /** Si hay una conexión abierta: `connect` la abre y `disconnect` o `close` la cierran. */
  linked = false;
  /** Cuántas veces se llamó a `disconnect`. */
  disconnects = 0;
  /**
   * Como el servicio de verdad: al conectar queda en línea, con la descarga
   * inicial hecha, y sube su cola. Apagado, las pruebas deciden cada cosa.
   */
  syncsOnConnect = false;
  /** Cuántos puntos de control se pidieron. */
  checkpointRequests = 0;
  /** Con esto, la espera de un punto de control queda pendiente hasta `confirmCheckpoints`. */
  holdsCheckpoints = false;
  /**
   * Con esto, cada transacción de escritura deja en la cola lo que cambió en las
   * tablas que bajan, como los disparadores de PowerSync: un `PUT` por fila nueva y
   * un `PATCH` con las columnas que cambiaron.
   */
  tracksWrites = false;

  /**
   * `label`: con qué nombre se abrió, para saber qué base expone la app.
   * `sameFileAs`: otra instancia sobre el mismo archivo, como un segundo
   * `PowerSyncDatabase` con el mismo nombre. Comparten datos y cola; la conexión
   * y el estado de abierta o cerrada son de cada una.
   */
  constructor(
    tables: readonly LocalTable[],
    readonly label = '',
    sameFileAs?: TestDatabase,
  ) {
    this.file = sameFileAs?.file ?? createFile(tables);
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
    return this.file.sqlite.prepare(sql).all(...(params as SqlValue[])) as T[];
  }

  async getOptional<T>(sql: string, params: Params = []): Promise<T | null> {
    await this.gate;
    return (this.file.sqlite.prepare(sql).get(...(params as SqlValue[])) as T | undefined) ?? null;
  }

  async get<T>(sql: string, params: Params = []): Promise<T> {
    const row = await this.getOptional<T>(sql, params);
    if (row === null) {
      throw new Error(`Sin resultados: ${sql}`);
    }
    return row;
  }

  async execute(sql: string, params: Params = []): Promise<{ rowsAffected: number }> {
    const result = this.file.sqlite.prepare(sql).run(...(params as SqlValue[]));
    return { rowsAffected: Number(result.changes) };
  }

  async writeTransaction<T>(callback: (tx: TestDatabase) => Promise<T>): Promise<T> {
    const before = this.tracksWrites ? this.syncedRows() : null;
    this.file.sqlite.exec('BEGIN');
    try {
      const result = await callback(this);
      this.file.sqlite.exec('COMMIT');
      if (before) {
        this.enqueueChanges(before);
      }
      return result;
    } catch (error) {
      this.file.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  /** Las filas de las tablas que bajan, por tabla y por id. */
  private syncedRows(): Map<string, TableRows> {
    const tables = this.file.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    const rows = new Map<string, TableRows>();
    for (const { name } of tables) {
      if (name === QUEUE_TABLE || name.startsWith(DEVICE_TABLE_PREFIX)) {
        continue;
      }
      const found = this.file.sqlite.prepare(`SELECT * FROM "${name}"`).all() as Record<
        string,
        SqlValue
      >[];
      rows.set(name, new Map(found.map((row) => [String(row.id), row])));
    }
    return rows;
  }

  /** Pone en la cola, como una sola transacción, lo que cambió desde `before`. */
  private enqueueChanges(before: Map<string, TableRows>): void {
    const crud: CrudEntry[] = [];
    for (const [table, rows] of this.syncedRows()) {
      for (const [id, row] of rows) {
        const previous = before.get(table)?.get(id);
        const { id: _id, [METADATA]: metadata, ...columns } = row;
        const changed = Object.entries(columns).filter(([name, value]) =>
          previous ? previous[name] !== value : value !== null,
        );
        if (previous && changed.length === 0 && previous[METADATA] === metadata) {
          continue;
        }
        this.file.lastEntry += 1;
        crud.push({
          table,
          id,
          op: previous ? UpdateType.PATCH : UpdateType.PUT,
          opData: Object.fromEntries(changed),
          clientId: this.file.lastEntry,
          metadata: typeof metadata === 'string' ? metadata : undefined,
        } as CrudEntry);
      }
    }
    if (crud.length > 0) {
      this.enqueue(crud);
    }
  }

  readonly read: ReadLocal = (sql, params) => this.getAll(sql, params);

  /** Lo que baja del servidor: se escribe directo, sin pasar por la cola. */
  seed(table: string, row: Record<string, SqlValue>): void {
    const columns = Object.keys(row);
    this.file.sqlite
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
    this.linked = false;
  }

  /** Como el SDK: primero desconecta, con su espera, y después vacía el archivo. */
  async disconnectAndClear(): Promise<void> {
    await this.disconnecting;
    this.linked = false;
    const tables = this.file.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    for (const { name } of tables) {
      this.file.sqlite.exec(`DELETE FROM "${name}"`);
    }
    this.file.pending.length = 0;
    this.cleared = true;
  }

  async connect(options: TestConnection): Promise<void> {
    this.connections.push(options);
    if (this.connectError) {
      throw this.connectError;
    }
    this.linked = true;
    if (this.syncsOnConnect) {
      this.emitStatus({ connected: true, hasSynced: true });
      void this.runUpload(options);
    }
  }

  /** Sube la cola como lo hace PowerSync al conectar: sola y avisando en su estado. */
  async runUpload(connection = this.connections.at(-1)): Promise<void> {
    this.emitStatus({ uploading: true });
    await connection?.upload({ database: this.powerSync }).catch(() => undefined);
    this.emitStatus({ uploading: false });
  }

  /** Detiene `disconnect` hasta llamar a la función que devuelve, como con un envío viajando. */
  holdDisconnect(): () => void {
    const { held, release } = gate();
    this.disconnecting = held;
    return release;
  }

  async disconnect(): Promise<void> {
    this.disconnects += 1;
    await this.disconnecting;
    this.linked = false;
    this.emitStatus({ connected: false });
  }

  /** Solo el modo de peticiones deja pedir un punto de control, como en el SDK. */
  async requestCheckpoint(): Promise<{
    hasSynced: boolean;
    waitForSync(options?: { signal?: AbortSignal }): Promise<void>;
  }> {
    if (!this.linked || this.connections.at(-1)?.checkpointMode !== 'requests') {
      throw new Error('Connected with legacy checkpoint mode, cannot request checkpoints.');
    }
    this.checkpointRequests += 1;
    return {
      hasSynced: false,
      waitForSync: ({ signal } = {}) =>
        new Promise<void>((resolve, reject) => {
          if (!this.holdsCheckpoints) {
            resolve();
            return;
          }
          this.checkpointWaits.push(resolve);
          signal?.addEventListener('abort', () => reject(new Error('Espera cancelada.')));
        }),
    };
  }

  /** La app se cerró: se pierde lo que estaba en memoria; los datos y la cola quedan. */
  restart(): void {
    this.disconnecting = null;
    this.linked = false;
    this.holdsCheckpoints = false;
    this.emitStatus({ connected: false, hasSynced: false, uploading: false });
  }

  /** El servicio confirma los puntos de control que se estaban esperando. */
  confirmCheckpoints(): void {
    this.checkpointWaits.splice(0).forEach((confirm) => confirm());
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

  /** Simula un cambio de estado de la conexión; lo que no se pasa queda como estaba. */
  emitStatus(change: Partial<TestStatus>): void {
    this.status = { ...this.status, ...change };
    this.currentStatus = toSyncStatus(this.status);
    for (const listener of this.listeners) {
      listener.statusChanged?.(this.currentStatus);
    }
  }

  /** Agrega una transacción a la cola y devuelve con qué se marca como atendida. */
  enqueue(crud: CrudEntry[]): jest.Mock<Promise<void>, []> {
    this.file.lastTransaction += 1;
    const transaction = this.file.lastTransaction;
    for (const entry of crud) {
      this.file.sqlite
        .prepare('INSERT INTO ps_crud (tx_id, data) VALUES (?, ?)')
        .run(transaction, JSON.stringify(entry));
    }
    const complete = jest.fn(async () => {
      this.file.sqlite.prepare('DELETE FROM ps_crud WHERE tx_id = ?').run(transaction);
      this.file.pending.shift();
    });
    this.file.pending.push({ crud, complete });
    return complete;
  }

  async getNextCrudTransaction(): Promise<PendingTransaction | null> {
    return this.file.pending[0] ?? null;
  }

  /** Las transacciones que esperan en la cola, en orden. */
  get queued(): readonly PendingTransaction[] {
    return this.file.pending;
  }

  get powerSync(): CommonPowerSyncDatabase {
    return this as unknown as CommonPowerSyncDatabase;
  }
}

/** El nombre con que la sesión de las pruebas abre su base. */
export const TEST_DB_FILE = 'prueba_business-1_user-1.db';

/**
 * Solo para las pruebas: lo que un dispositivo conserva entre aperturas de la
 * app. La base en claro, la cifrada con su llave y la marca del paso. `open`
 * decide qué entregar con la misma función que usa la app.
 */
export class TestDevice {
  mark: TransitionMark | null = null;
  hasKey = false;
  plain: TestDatabase | null;
  encrypted: TestDatabase | null = null;
  /** Lo que se le pidió a la base cifrada, en orden. */
  readonly steps: string[] = [];
  /** Al llegar a este paso la operación ya no regresa: la app se cerró ahí. */
  stopsAt: string | null = null;
  /** La descarga inicial de la base cifrada no termina sola. */
  holdsDownload = false;
  /** El punto de control de la base cifrada queda pendiente hasta confirmarlo. */
  holdsCheckpoints = false;

  constructor(
    private readonly tables: readonly LocalTable[],
    readonly filename = TEST_DB_FILE,
  ) {
    this.plain = this.newPlain();
  }

  private newPlain(): TestDatabase {
    const database = new TestDatabase(this.tables, this.filename);
    database.syncsOnConnect = true;
    return database;
  }

  private newEncrypted(): TestDatabase {
    const database = new TestDatabase(this.tables, 'cifrada');
    database.syncsOnConnect = !this.holdsDownload;
    database.holdsCheckpoints = this.holdsCheckpoints;
    return database;
  }

  private async step(name: string): Promise<void> {
    this.steps.push(name);
    if (this.stopsAt === name) {
      await new Promise(() => undefined);
    }
  }

  private async openEncrypted(): Promise<CommonPowerSyncDatabase> {
    if (!this.encrypted || !this.hasKey) {
      throw new Error('La base cifrada no tiene una llave con la que abrir.');
    }
    await this.encrypted.init();
    return this.encrypted.powerSync;
  }

  readonly target: EncryptedTarget = {
    create: async () => {
      await this.step('marca preparando');
      this.mark = 'preparando';
      await this.step('crea');
      this.hasKey = true;
      this.encrypted = this.newEncrypted();
      return this.openEncrypted();
    },
    reopen: async () => {
      await this.step('reabre');
      return this.openEncrypted();
    },
    activate: async () => {
      await this.step('marca cifrada');
      this.mark = 'cifrada';
      await this.step('activada');
    },
    discard: async () => {
      await this.step('descarta');
      this.encrypted = null;
      this.hasKey = false;
      this.mark = null;
    },
  };

  /** Lo que hace `openDatabase` con este dispositivo, con el paso ofrecido. */
  private readonly choose: OpenDatabase = async () => {
    const choice = chooseDatabase(
      this.mark,
      this.plain ? 'plain' : 'absent',
      this.encrypted ? 'encrypted' : 'absent',
    );
    if (choice.use === 'none') {
      return { status: 'locked', reason: choice.reason };
    }
    if (choice.use === 'target') {
      if (choice.removePlain) {
        this.plain = null;
      }
      this.encrypted ??= this.newEncrypted();
      this.encrypted.syncsOnConnect = true;
      return this.encrypted.opened(async () => undefined);
    }
    if (choice.discardTarget) {
      this.encrypted = null;
      this.hasKey = false;
      this.mark = null;
    }
    this.plain ??= this.newPlain();
    await this.plain.init();
    return { status: 'ready', database: this.plain.powerSync, transition: this.target };
  };

  private openerOfThisRun(): OpenDatabase {
    return (schema, filename) => this.choose(schema, filename);
  }

  /**
   * Con qué abre la app en esta ejecución. Cada ejecución tiene la suya, como su
   * propio JavaScript: lo que la app recordaba de las aperturas anteriores se va
   * con ella.
   */
  open: OpenDatabase = this.openerOfThisRun();

  /** La app se cerró y volvió a abrir: lo que estaba en memoria se pierde, los archivos no. */
  restart(): void {
    this.open = this.openerOfThisRun();
    this.stopsAt = null;
    this.holdsDownload = false;
    this.holdsCheckpoints = false;
    this.plain?.restart();
    this.encrypted?.restart();
  }
}
