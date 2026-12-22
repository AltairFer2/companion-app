import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';

import type { ApiClient, Schemas } from '@/core/api';

import { deactivateRow, METADATA_COLUMN, saveRow } from './localData';
import type { LocalRow } from './rows';
import { STATUS_ACTIVE, STATUS_COLUMN } from './rows';
import { ACCEPTED_TABLE, SENT_TABLE } from './schema';
import { TestDatabase } from './testDatabase';
import type { LocalTable, RejectedChange } from './types';
import type { SyncOperation } from './upload';
import { UNVERIFIED_VERSION, uploadPending } from './upload';

// Un registro que se da de alta en el dispositivo y se cambia antes de que baje su
// primera versión. Las filas las escriben `saveRow` y `deactivateRow`, como las
// pantallas; la cola se arma con lo que esas escrituras cambiaron, como la deja
// PowerSync: un alta completa, o solo las columnas que cambiaron con su `_metadata`.

type UploadResult = Schemas['UploadResult'];

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
  search: ['name'],
};

const PRODUCTS: LocalTable = {
  table: 'ope_producto',
  fields: { name: { column: 'nombre', type: 'text' } },
  search: ['name'],
  children: {
    variants: {
      kind: 'rows',
      table: 'ope_variante',
      parentColumn: 'id_producto_fk',
      fields: {
        name: { column: 'nombre', type: 'text' },
        price: { column: 'precio', type: 'text' },
      },
    },
  },
};

const TABLES = [BRANDS, PRODUCTS];
const INITIAL_VERSION = 1;
const VERSION_CONFLICT = 'conflicto_version';
const INVALID_DATA = 'datos_invalidos';
/** El rechazo de la API a una edición sin versión, tal como llegó a la tablet (2026-12-21). */
const VERSION_REQUIRED = {
  code: INVALID_DATA,
  message: 'Revisa los datos enviados.',
  fields: { version: ['Este campo no puede ser nulo.'] },
};

interface Stored {
  version: number;
  active: boolean;
  data: Record<string, unknown>;
}

/**
 * La API con lo que importa aquí: un alta deja la versión en 1, una edición exige
 * la versión vigente, una inactivación la comprueba solo si llega, cada cambio
 * aceptado la sube una vez y una llave repetida devuelve la primera respuesta.
 */
class FakeApi {
  readonly records = new Map<string, Stored>();
  readonly requests: SyncOperation[][] = [];
  private readonly seen = new Map<string, { body: string; result: UploadResult }>();
  /** La siguiente respuesta se pierde aunque el servidor ya aplicó el cambio. */
  loseNextResponse = false;
  /** Las altas se rechazan, como con un dato que la API no acepta. */
  rejectCreates = false;

  readonly api = {
    post: jest.fn(async (_path: string, body: { operations: SyncOperation[] }) => {
      this.requests.push(JSON.parse(JSON.stringify(body.operations)) as SyncOperation[]);
      const results = body.operations.map((operation) => this.apply(operation));
      if (this.loseNextResponse) {
        this.loseNextResponse = false;
        throw new Error('Se cortó la conexión antes de la respuesta.');
      }
      return { results };
    }),
  };

  get client(): ApiClient {
    return this.api as unknown as ApiClient;
  }

  /** Otro dispositivo cambia el registro: la versión sube una vez. */
  editElsewhere(id: string, data: Record<string, unknown>): void {
    const record = this.records.get(id);
    if (record) {
      record.data = { ...record.data, ...data };
      record.version += 1;
    }
  }

  private apply(operation: SyncOperation): UploadResult {
    const body = JSON.stringify({ ...operation, key: undefined });
    const previous = this.seen.get(operation.key);
    if (previous) {
      return previous.body === body
        ? previous.result
        : this.rejected(operation, { code: 'llave_idempotencia_reutilizada' });
    }
    const result = this.change(operation);
    this.seen.set(operation.key, { body, result });
    return result;
  }

  private change(operation: SyncOperation): UploadResult {
    const { version, ...data } = operation.payload ?? {};
    if (operation.action === 'create') {
      if (this.rejectCreates) {
        return this.rejected(operation, { code: INVALID_DATA });
      }
      this.records.set(operation.id, { version: INITIAL_VERSION, active: true, data });
      return this.accepted(operation);
    }
    const record = this.records.get(operation.id);
    if (!record) {
      return this.rejected(operation, { code: 'no_encontrado' });
    }
    const inactivates = operation.action === 'deactivate';
    if (!inactivates && typeof version !== 'number') {
      return this.rejected(operation, VERSION_REQUIRED);
    }
    if (typeof version === 'number' && version !== record.version) {
      return this.rejected(operation, { code: VERSION_CONFLICT });
    }
    record.data = { ...record.data, ...data };
    record.active = !inactivates;
    record.version += 1;
    return this.accepted(operation);
  }

  private accepted(operation: SyncOperation): UploadResult {
    return { key: operation.key, id: operation.id, status: 'accepted' };
  }

  private rejected(operation: SyncOperation, error: Record<string, unknown>): UploadResult {
    return {
      key: operation.key,
      id: operation.id,
      status: 'rejected',
      error: { message: String(error.code), ...error },
    };
  }
}

type Snapshot = Map<string, Map<string, LocalRow>>;

function tablesOf(local: LocalTable): string[] {
  return [local.table, ...Object.values(local.children ?? {}).map((child) => child.table)];
}

async function snapshot(db: TestDatabase, local: LocalTable): Promise<Snapshot> {
  const tables: Snapshot = new Map();
  for (const table of tablesOf(local)) {
    const rows = await db.read(`SELECT * FROM "${table}"`, []);
    tables.set(table, new Map(rows.map((row) => [String(row.id), row])));
  }
  return tables;
}

let nextEntry = 1;

/** La entrada que PowerSync apunta por una fila: `PUT` al insertarla, `PATCH` con lo que cambió. */
function entryOf(table: string, before: LocalRow | undefined, after: LocalRow): CrudEntry | null {
  const { id, [METADATA_COLUMN]: metadata, ...columns } = after;
  const changed = Object.entries(columns).filter(([name, value]) =>
    before ? before[name] !== value : value !== null,
  );
  if (before && changed.length === 0 && before[METADATA_COLUMN] === metadata) {
    return null;
  }
  const clientId = nextEntry;
  nextEntry += 1;
  return {
    table,
    id: String(id),
    op: before ? UpdateType.PATCH : UpdateType.PUT,
    opData: Object.fromEntries(changed),
    clientId,
    metadata: typeof metadata === 'string' ? metadata : undefined,
  } as CrudEntry;
}

/** Hace una escritura local y deja su transacción en la cola, sin conexión. */
async function offline<Result>(
  db: TestDatabase,
  local: LocalTable,
  write: () => Promise<Result>,
): Promise<Result> {
  const before = await snapshot(db, local);
  const result = await write();
  const after = await snapshot(db, local);
  const crud: CrudEntry[] = [];
  for (const table of tablesOf(local)) {
    for (const [id, row] of after.get(table) ?? []) {
      const entry = entryOf(table, before.get(table)?.get(id), row);
      if (entry) {
        crud.push(entry);
      }
    }
  }
  db.enqueue(crud);
  return result;
}

function createBrand(db: TestDatabase, name: string): Promise<string> {
  return offline(db, BRANDS, () => saveRow(db.powerSync, BRANDS, { body: { name } }));
}

function renameBrand(db: TestDatabase, id: string, name: string): Promise<string> {
  return offline(db, BRANDS, () => saveRow(db.powerSync, BRANDS, { id, body: { name } }));
}

/** La fila local recibe lo que guardó otro dispositivo, como la deja una descarga. */
async function receiveBrand(
  db: TestDatabase,
  id: string,
  name: string,
  version: number,
): Promise<void> {
  await db.execute('UPDATE ope_marca SET nombre = ?, version = ? WHERE id = ?', [
    name,
    version,
    id,
  ]);
}

/** Una edición de marca puesta en la cola a mano, con los metadatos que se le den. */
function enqueueRename(db: TestDatabase, id: string, name: string, metadata?: string): void {
  const clientId = nextEntry;
  nextEntry += 1;
  const opData: Record<string, unknown> = { nombre: name };
  db.enqueue([
    { table: BRANDS.table, id, op: UpdateType.PATCH, opData, clientId, metadata } as CrudEntry,
  ]);
}

/** La app se cierra justo después de confirmar la transacción que va subiendo. */
function closeAppAfterOneTransaction(db: TestDatabase): void {
  const next = db.getNextCrudTransaction.bind(db);
  jest
    .spyOn(db, 'getNextCrudTransaction')
    .mockImplementationOnce(next)
    .mockRejectedValueOnce(new Error('La app se cerró.'));
}

async function upload(
  db: TestDatabase,
  server: FakeApi,
  onRejected: (change: RejectedChange) => void,
): Promise<void> {
  await uploadPending(db.powerSync, server.client, TABLES, onRejected);
}

function sent(server: FakeApi): SyncOperation[] {
  return server.requests.flat();
}

beforeEach(() => {
  nextEntry = 1;
});

describe('un registro dado de alta en el dispositivo y cambiado antes de recibir su versión', () => {
  it('guarda el alta y la edición hechas sin conexión al reconectar', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');

    await upload(db, server, onRejected);

    expect(sent(server)).toEqual([
      {
        key: 'cliente-1:1',
        table: 'ope_marca',
        action: 'create',
        id,
        payload: { name: 'PRUEBA ALTA' },
      },
      {
        key: 'cliente-1:2',
        table: 'ope_marca',
        action: 'update',
        id,
        payload: { name: 'PRUEBA ALTA EDITADA', version: INITIAL_VERSION },
      },
    ]);
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.records.get(id)).toEqual({
      version: INITIAL_VERSION + 1,
      active: true,
      data: { name: 'PRUEBA ALTA EDITADA' },
    });
  });

  it('guarda la edición hecha después de que la API aceptó el alta y antes de recibirla', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await upload(db, server, onRejected);

    // La replicación va atrasada: la fila local sigue sin versión.
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');
    await upload(db, server, onRejected);

    expect(sent(server).map((operation) => operation.payload?.version)).toEqual([
      undefined,
      INITIAL_VERSION,
    ]);
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.records.get(id)?.data).toEqual({ name: 'PRUEBA ALTA EDITADA' });
  });

  it('encadena varios cambios seguidos, y la inactivación, a partir del alta', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await renameBrand(db, id, 'PRUEBA ALTA B');
    await renameBrand(db, id, 'PRUEBA ALTA C');
    await offline(db, BRANDS, () => deactivateRow(db.powerSync, BRANDS, id));

    await upload(db, server, onRejected);

    expect(sent(server).map((operation) => [operation.action, operation.payload?.version])).toEqual(
      [
        ['create', undefined],
        ['update', INITIAL_VERSION],
        ['update', INITIAL_VERSION + 1],
        ['deactivate', INITIAL_VERSION + 2],
      ],
    );
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.records.get(id)).toEqual({
      version: INITIAL_VERSION + 3,
      active: false,
      data: { name: 'PRUEBA ALTA C' },
    });
  });

  it('conserva la edición pendiente si la app se cierra después de que la API aceptó el alta', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');

    closeAppAfterOneTransaction(db);
    await expect(upload(db, server, onRejected)).rejects.toThrow('La app se cerró.');
    expect(sent(server).map((operation) => operation.action)).toEqual(['create']);
    await upload(db, server, onRejected);

    expect(sent(server).map((operation) => [operation.action, operation.payload?.version])).toEqual(
      [
        ['create', undefined],
        ['update', INITIAL_VERSION],
      ],
    );
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.records.get(id)).toEqual({
      version: INITIAL_VERSION + 1,
      active: true,
      data: { name: 'PRUEBA ALTA EDITADA' },
    });
  });

  it('repite el alta idéntica si su respuesta se perdió, y después manda la edición', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');

    server.loseNextResponse = true;
    await expect(upload(db, server, onRejected)).rejects.toThrow('Se cortó la conexión');
    await upload(db, server, onRejected);

    const [first, retry, edit] = sent(server);
    expect(retry).toEqual(first);
    expect(edit?.payload).toEqual({ name: 'PRUEBA ALTA EDITADA', version: INITIAL_VERSION });
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.records.get(id)?.version).toBe(INITIAL_VERSION + 1);
  });

  it('si otro dispositivo lo cambió antes, la edición sale en conflicto y gana lo guardado', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');

    closeAppAfterOneTransaction(db);
    await expect(upload(db, server, onRejected)).rejects.toThrow('La app se cerró.');
    server.editElsewhere(id, { name: 'PRUEBA ALTA DE OTRO' });
    await upload(db, server, onRejected);

    // Nunca se tomó la versión del servidor: la edición salió con la que dejó el alta.
    expect(sent(server)[1]?.payload?.version).toBe(INITIAL_VERSION);
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith(
      expect.objectContaining({ id, code: VERSION_CONFLICT }),
    );
    expect(server.records.get(id)).toEqual({
      version: INITIAL_VERSION + 1,
      active: true,
      data: { name: 'PRUEBA ALTA DE OTRO' },
    });
  });

  it('un alta rechazada no inicia la cadena', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    server.rejectCreates = true;
    const id = await createBrand(db, 'PRUEBA ALTA');
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');

    await upload(db, server, onRejected);

    expect(sent(server).map((operation) => [operation.action, operation.payload?.version])).toEqual(
      [
        ['create', undefined],
        ['update', null],
      ],
    );
    expect(onRejected).toHaveBeenCalledTimes(2);
    expect(server.records.has(id)).toBe(false);
    expect(await db.read(`SELECT * FROM ${ACCEPTED_TABLE}`, [])).toEqual([]);
  });

  it('repite sin cambiarlo un envío que ya estaba preparado, aunque la cadena ya exista', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await upload(db, server, onRejected);
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');
    // La edición se preparó y se mandó sin versión antes de este arreglo; su
    // respuesta nunca llegó. La llave y el contenido guardados son los que valen.
    const prepared: SyncOperation = {
      key: 'cliente-1:2',
      table: 'ope_marca',
      action: 'update',
      id,
      payload: { name: 'PRUEBA ALTA EDITADA', version: null },
    };
    await db.execute(
      `INSERT INTO ${SENT_TABLE} (id, operaciones, versiones_capturadas) VALUES (?, ?, ?)`,
      ['2', JSON.stringify([prepared]), JSON.stringify([null])],
    );

    await upload(db, server, onRejected);

    expect(sent(server)[1]).toEqual(prepared);
    expect(onRejected).toHaveBeenCalledWith(expect.objectContaining({ id, code: INVALID_DATA }));
    expect(server.records.get(id)?.version).toBe(INITIAL_VERSION);
  });

  it('manda con la versión del alta un producto al que solo le cambiaron una presentación', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await offline(db, PRODUCTS, () =>
      saveRow(db.powerSync, PRODUCTS, {
        body: { name: 'PRUEBA CUADERNO', variants: [{ name: 'Rayas', price: '35.00' }] },
      }),
    );
    const [variant] = await db.read('SELECT id FROM ope_variante WHERE id_producto_fk = ?', [id]);
    await offline(db, PRODUCTS, () =>
      saveRow(db.powerSync, PRODUCTS, {
        id,
        body: {
          name: 'PRUEBA CUADERNO',
          variants: [{ id: variant?.id, name: 'Rayas', price: '36.50' }],
        },
      }),
    );

    await upload(db, server, onRejected);

    const [created, edited] = sent(server);
    expect(created?.action).toBe('create');
    expect(edited?.payload).toEqual({
      version: INITIAL_VERSION,
      variants: [{ id: variant?.id, name: 'Rayas', price: '36.50' }],
    });
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.records.get(id)?.version).toBe(INITIAL_VERSION + 1);
  });
});

describe('la versión que baja de otro dispositivo antes de subir lo guardado sin versión', () => {
  const OTHER_VERSION = INITIAL_VERSION + 1;

  it('la edición sale con la versión que dejó el alta, da conflicto y queda lo del otro', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await renameBrand(db, id, 'PRUEBA ALTA EDITADA');
    // La edición quedó en la cola diciendo que la fila no tenía versión.
    expect(await db.read(`SELECT ${METADATA_COLUMN} FROM ope_marca WHERE id = ?`, [id])).toEqual([
      { [METADATA_COLUMN]: JSON.stringify({ version: null }) },
    ]);

    closeAppAfterOneTransaction(db);
    await expect(upload(db, server, onRejected)).rejects.toThrow('La app se cerró.');
    expect(server.records.get(id)?.version).toBe(INITIAL_VERSION);
    server.editElsewhere(id, { name: 'PRUEBA ALTA DE OTRO' });
    await receiveBrand(db, id, 'PRUEBA ALTA DE OTRO', OTHER_VERSION);
    await upload(db, server, onRejected);

    // Con la versión de la fila, la edición habría pisado el cambio del otro.
    expect(sent(server)[1]).toEqual({
      key: 'cliente-1:2',
      table: 'ope_marca',
      action: 'update',
      id,
      payload: { name: 'PRUEBA ALTA EDITADA', version: INITIAL_VERSION },
    });
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith(
      expect.objectContaining({ id, code: VERSION_CONFLICT }),
    );
    expect(server.records.get(id)).toEqual({
      version: OTHER_VERSION,
      active: true,
      data: { name: 'PRUEBA ALTA DE OTRO' },
    });
  });

  it('la inactivación guardada sin versión tampoco toma la de la fila', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await offline(db, BRANDS, () => deactivateRow(db.powerSync, BRANDS, id));

    closeAppAfterOneTransaction(db);
    await expect(upload(db, server, onRejected)).rejects.toThrow('La app se cerró.');
    server.editElsewhere(id, { name: 'PRUEBA ALTA DE OTRO' });
    await receiveBrand(db, id, 'PRUEBA ALTA DE OTRO', OTHER_VERSION);
    await upload(db, server, onRejected);

    expect(sent(server)[1]?.payload).toEqual({ version: INITIAL_VERSION });
    expect(onRejected).toHaveBeenCalledWith(
      expect.objectContaining({ id, code: VERSION_CONFLICT }),
    );
    expect(server.records.get(id)).toEqual({
      version: OTHER_VERSION,
      active: true,
      data: { name: 'PRUEBA ALTA DE OTRO' },
    });
  });

  it.each([
    ['sin metadatos', undefined],
    ['con metadatos sin versión', '{}'],
    ['con metadatos ilegibles', 'no es JSON'],
  ])('una entrada %s sale, como antes, con la versión de la fila', async (_case, metadata) => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await createBrand(db, 'PRUEBA ALTA');
    await upload(db, server, onRejected);
    server.editElsewhere(id, { name: 'PRUEBA ALTA DE OTRO' });
    await receiveBrand(db, id, 'PRUEBA ALTA DE OTRO', OTHER_VERSION);

    enqueueRename(db, id, 'PRUEBA ALTA EDITADA', metadata);
    await upload(db, server, onRejected);

    expect(sent(server)[1]?.payload).toEqual({
      name: 'PRUEBA ALTA EDITADA',
      version: OTHER_VERSION,
    });
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.records.get(id)).toEqual({
      version: OTHER_VERSION + 1,
      active: true,
      data: { name: 'PRUEBA ALTA EDITADA' },
    });
  });
});

describe('una inactivación sin versión comprobada, con la cola que dejó la versión publicada', () => {
  const OTHER_VERSION = INITIAL_VERSION + 1;

  /**
   * La versión publicada subía el alta sin apuntarla. La inactivación se guardó
   * antes de que bajara la versión, así que quedó en la cola diciendo que no había.
   */
  async function queueFromPublishedVersion(db: TestDatabase, server: FakeApi): Promise<string> {
    const id = await createBrand(db, 'PRUEBA ALTA');
    await upload(db, server, jest.fn());
    await db.execute(`DELETE FROM ${ACCEPTED_TABLE}`);
    await offline(db, BRANDS, () => deactivateRow(db.powerSync, BRANDS, id));
    expect(await db.read(`SELECT ${METADATA_COLUMN} FROM ope_marca WHERE id = ?`, [id])).toEqual([
      { [METADATA_COLUMN]: JSON.stringify({ version: null }) },
    ]);
    return id;
  }

  it('no se prepara ni se manda: se avisa y queda el registro como está en el servidor', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await queueFromPublishedVersion(db, server);
    server.editElsewhere(id, { name: 'PRUEBA ALTA DE OTRO' });
    await receiveBrand(db, id, 'PRUEBA ALTA DE OTRO', OTHER_VERSION);
    const prepared = jest.spyOn(db.powerSync, 'execute');

    await upload(db, server, onRejected);

    // La API inactiva sin comprobar nada si no recibe versión: habría pisado al otro.
    expect(sent(server).map((operation) => operation.action)).toEqual(['create']);
    expect(prepared).not.toHaveBeenCalledWith(
      expect.stringContaining(`INSERT INTO "${SENT_TABLE}"`),
      expect.anything(),
    );
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith({
      table: 'ope_marca',
      id,
      code: UNVERIFIED_VERSION,
      message: '',
    });
    expect(server.records.get(id)).toEqual({
      version: OTHER_VERSION,
      active: true,
      data: { name: 'PRUEBA ALTA DE OTRO' },
    });
    // Atendida: la cola no se detiene y la persona puede repetir la acción.
    expect(await db.getNextCrudTransaction()).toBeNull();
  });

  it('al repetirla con la versión que ya bajó, se manda y se aplica', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await queueFromPublishedVersion(db, server);
    await receiveBrand(db, id, 'PRUEBA ALTA', INITIAL_VERSION);
    await upload(db, server, onRejected);
    // Al bajar el servidor, la fila vuelve a estar activa y con su versión.
    await db.execute(`UPDATE ope_marca SET ${STATUS_COLUMN} = ? WHERE id = ?`, [STATUS_ACTIVE, id]);

    await offline(db, BRANDS, () => deactivateRow(db.powerSync, BRANDS, id));
    await upload(db, server, onRejected);

    expect(sent(server).map((operation) => [operation.action, operation.payload?.version])).toEqual(
      [
        ['create', undefined],
        ['deactivate', INITIAL_VERSION],
      ],
    );
    expect(onRejected.mock.calls.map(([change]) => change.code)).toEqual([UNVERIFIED_VERSION]);
    expect(server.records.get(id)).toMatchObject({ version: INITIAL_VERSION + 1, active: false });
  });

  it('la que ya estaba preparada sin versión no se repite: se descarta con el mismo aviso', async () => {
    const db = new TestDatabase(TABLES);
    const server = new FakeApi();
    const onRejected = jest.fn();
    const id = await queueFromPublishedVersion(db, server);
    // La versión publicada la preparó y la mandó así; su respuesta nunca llegó.
    const prepared: SyncOperation = {
      key: 'cliente-1:2',
      table: 'ope_marca',
      action: 'deactivate',
      id,
      payload: { version: null },
    };
    await db.execute(
      `INSERT INTO ${SENT_TABLE} (id, operaciones, versiones_capturadas) VALUES (?, ?, ?)`,
      ['2', JSON.stringify([prepared]), JSON.stringify([null])],
    );

    await upload(db, server, onRejected);

    expect(sent(server).map((operation) => operation.action)).toEqual(['create']);
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith({
      table: 'ope_marca',
      id,
      code: UNVERIFIED_VERSION,
      message: '',
    });
    expect(server.records.get(id)).toMatchObject({ version: INITIAL_VERSION, active: true });
    expect(await db.read(`SELECT id FROM ${SENT_TABLE}`, [])).toEqual([]);
    expect(await db.getNextCrudTransaction()).toBeNull();
  });
});
