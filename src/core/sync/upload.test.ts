import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';

import type { ApiClient, Schemas } from '@/core/api';

import { saveRow } from './localData';
import { ACCEPTED_TABLE, SENT_TABLE } from './schema';
import { TestDatabase } from './testDatabase';
import type { LocalTable, RejectedChange } from './types';
import type { SyncOperation } from './upload';
import { acceptedVersions, pendingSaves, uploadPending } from './upload';

// Guardados sin conexión del mismo producto que suben en varias veces, con la app
// cerrada en medio. Las entradas de la cola se escriben a mano, como las deja
// PowerSync; las filas locales las escribe `saveRow`, como el formulario.

type UploadResult = Schemas['UploadResult'];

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

const PRODUCT_ID = 'producto-1';
const VARIANT_ID = 'variante-1';
const OPENED_VERSION = 4;
const VERSION_CONFLICT = 'conflicto_version';

/**
 * La API con lo que importa aquí: compara la versión, sube una sola vez por cambio
 * aceptado y reconoce una llave repetida solo si el contenido es el mismo.
 */
class FakeServer {
  product = { version: OPENED_VERSION, name: 'Cuaderno', price: '35.00' };
  readonly requests: SyncOperation[][] = [];
  private readonly seen = new Map<string, { body: string; result: UploadResult }>();
  /** La siguiente respuesta se pierde aunque el servidor ya aplicó el cambio. */
  loseNextResponse = false;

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

  /** Alguien guarda desde la web: la versión sube una vez. */
  webEdit(price: string): void {
    this.product.price = price;
    this.product.version += 1;
  }

  private apply(operation: SyncOperation): UploadResult {
    const body = JSON.stringify({ ...operation, key: undefined });
    const previous = this.seen.get(operation.key);
    if (previous) {
      return previous.body === body
        ? previous.result
        : this.rejected(operation, 'llave_idempotencia_reutilizada');
    }
    const result = this.update(operation);
    this.seen.set(operation.key, { body, result });
    return result;
  }

  private update(operation: SyncOperation): UploadResult {
    const payload = operation.payload ?? {};
    if (payload.version !== null && payload.version !== this.product.version) {
      return this.rejected(operation, VERSION_CONFLICT);
    }
    if (typeof payload.name === 'string') {
      this.product.name = payload.name;
    }
    const [variant] = (payload.variants ?? []) as { price?: string }[];
    if (variant?.price) {
      this.product.price = variant.price;
    }
    this.product.version += 1;
    return { key: operation.key, id: operation.id, status: 'accepted' };
  }

  private rejected(operation: SyncOperation, code: string): UploadResult {
    return {
      key: operation.key,
      id: operation.id,
      status: 'rejected',
      error: { code, message: code },
    };
  }
}

function seedProduct(db: TestDatabase): void {
  db.seed('ope_producto', {
    id: PRODUCT_ID,
    nombre: 'Cuaderno',
    id_estatus_fk: 1,
    version: OPENED_VERSION,
  });
  db.seed('ope_variante', {
    id: VARIANT_ID,
    id_producto_fk: PRODUCT_ID,
    nombre: 'Rayas',
    precio: '35.00',
    id_estatus_fk: 1,
    version: 1,
  });
}

let nextEntry = 1;

function entry(table: string, id: string, opData: Record<string, unknown>, metadata?: string) {
  const clientId = nextEntry;
  nextEntry += 1;
  return { table, id, op: UpdateType.PATCH, opData, clientId, metadata } as CrudEntry;
}

/** Guarda desde el formulario sin conexión y deja su transacción en la cola. */
async function saveOffline(
  db: TestDatabase,
  { name, price }: { name: string; price: string },
): Promise<void> {
  const [before] = await db.read('SELECT nombre, version FROM ope_producto WHERE id = ?', [
    PRODUCT_ID,
  ]);
  const [variant] = await db.read('SELECT precio FROM ope_variante WHERE id = ?', [VARIANT_ID]);
  await saveRow(db.powerSync, PRODUCTS, {
    id: PRODUCT_ID,
    body: { name, variants: [{ id: VARIANT_ID, name: 'Rayas', price }] },
  });
  // La versión que se tenía viaja con el cambio, aunque sea la misma en los dos guardados.
  const metadata = JSON.stringify({ version: before?.version });
  const crud = [
    entry('ope_producto', PRODUCT_ID, name === before?.nombre ? {} : { nombre: name }, metadata),
  ];
  if (price !== variant?.precio) {
    crud.push(entry('ope_variante', VARIANT_ID, { precio: price }));
  }
  db.enqueue(crud);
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
  server: FakeServer,
  onRejected: (change: RejectedChange) => void,
): Promise<void> {
  await uploadPending(db.powerSync, server.client, [PRODUCTS], onRejected);
}

function sentVersions(server: FakeServer): unknown[] {
  return server.requests.flat().map((operation) => operation.payload?.version);
}

beforeEach(() => {
  nextEntry = 1;
});

describe('guardados sin conexión seguidos del mismo producto', () => {
  it('conserva el precio y después el nombre, aunque la app se cierre entre las dos subidas', async () => {
    const db = new TestDatabase([PRODUCTS]);
    seedProduct(db);
    const server = new FakeServer();
    const onRejected = jest.fn();
    await saveOffline(db, { name: 'Cuaderno', price: '36.50' });
    await saveOffline(db, { name: 'Cuaderno profesional', price: '36.50' });

    closeAppAfterOneTransaction(db);
    await expect(upload(db, server, onRejected)).rejects.toThrow('La app se cerró.');
    expect(server.requests).toHaveLength(1);
    await upload(db, server, onRejected);

    expect(onRejected).not.toHaveBeenCalled();
    expect(server.product).toEqual({
      version: OPENED_VERSION + 2,
      name: 'Cuaderno profesional',
      price: '36.50',
    });
    // Los dos capturaron la misma versión; el segundo sale con la del primero más uno.
    expect(sentVersions(server)).toEqual([OPENED_VERSION, OPENED_VERSION + 1]);
    expect(await db.read(`SELECT * FROM ${SENT_TABLE}`, [])).toEqual([]);
  });

  it('si la web guarda entre los dos envíos, gana la web y sale el conflicto real', async () => {
    const db = new TestDatabase([PRODUCTS]);
    seedProduct(db);
    const server = new FakeServer();
    const onRejected = jest.fn();
    await saveOffline(db, { name: 'Cuaderno', price: '36.50' });
    await saveOffline(db, { name: 'Cuaderno profesional', price: '36.50' });

    closeAppAfterOneTransaction(db);
    await expect(upload(db, server, onRejected)).rejects.toThrow('La app se cerró.');
    server.webEdit('40.00');
    await upload(db, server, onRejected);

    expect(server.product).toEqual({
      version: OPENED_VERSION + 2,
      name: 'Cuaderno',
      price: '40.00',
    });
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith(
      expect.objectContaining({ id: PRODUCT_ID, code: VERSION_CONFLICT }),
    );
    // Nunca se tomó la versión del servidor: la cadena siguió con la suya.
    expect(sentVersions(server)).toEqual([OPENED_VERSION, OPENED_VERSION + 1]);
  });

  it('repite el mismo envío si la API lo aceptó y la app se cerró antes de confirmarlo', async () => {
    const db = new TestDatabase([PRODUCTS]);
    seedProduct(db);
    const server = new FakeServer();
    const onRejected = jest.fn();
    await saveOffline(db, { name: 'Cuaderno', price: '36.50' });

    server.loseNextResponse = true;
    await expect(upload(db, server, onRejected)).rejects.toThrow('Se cortó la conexión');
    // Con la app cerrada y abierta otra vez, el mismo producto se guarda de nuevo.
    await saveOffline(db, { name: 'Cuaderno', price: '37.00' });
    await upload(db, server, onRejected);

    const [first, retry, second] = server.requests.flat();
    expect(retry).toEqual(first);
    expect(second?.key).not.toBe(first?.key);
    expect(second?.payload?.version).toBe(OPENED_VERSION + 1);
    expect(onRejected).not.toHaveBeenCalled();
    expect(server.product).toEqual({
      version: OPENED_VERSION + 2,
      name: 'Cuaderno',
      price: '37.00',
    });
  });

  it('un rechazo nunca hace avanzar la versión', async () => {
    const db = new TestDatabase([PRODUCTS]);
    seedProduct(db);
    const server = new FakeServer();
    const onRejected = jest.fn();
    await saveOffline(db, { name: 'Cuaderno', price: '36.50' });
    await saveOffline(db, { name: 'Cuaderno profesional', price: '36.50' });
    server.webEdit('40.00');

    await upload(db, server, onRejected);

    expect(sentVersions(server)).toEqual([OPENED_VERSION, OPENED_VERSION]);
    expect(onRejected).toHaveBeenCalledTimes(2);
    expect(server.product).toEqual({
      version: OPENED_VERSION + 1,
      name: 'Cuaderno',
      price: '40.00',
    });
    expect(await db.read(`SELECT * FROM ${ACCEPTED_TABLE}`, [])).toEqual([]);
  });

  it('no da por atendido un rechazo hasta que quien lo recibe termina de anotarlo', async () => {
    const db = new TestDatabase([PRODUCTS]);
    seedProduct(db);
    const server = new FakeServer();
    await saveOffline(db, { name: 'Cuaderno', price: '36.50' });
    server.webEdit('40.00');
    const queuedWhileRecording: number[] = [];

    await upload(db, server, async () => {
      await Promise.resolve();
      queuedWhileRecording.push(await pendingSaves(db.powerSync));
    });

    expect(queuedWhileRecording).toEqual([1]);
    await expect(pendingSaves(db.powerSync)).resolves.toBe(0);
  });

  it('lo aceptado queda anotado por registro, con la versión que se mandó', async () => {
    const db = new TestDatabase([PRODUCTS]);
    seedProduct(db);
    await saveOffline(db, { name: 'Cuaderno', price: '36.50' });
    await upload(db, new FakeServer(), jest.fn());
    await expect(acceptedVersions(db.powerSync)).resolves.toEqual([
      { table: 'ope_producto', id: PRODUCT_ID, sent: OPENED_VERSION },
    ]);
  });
});
