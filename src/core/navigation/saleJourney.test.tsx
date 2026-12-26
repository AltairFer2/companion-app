/**
 * El recorrido completo de una venta, de punta a punta y sin sembrarla: se
 * cobra en Productos, se busca en «Ventas», sube, recibe su folio y se cancela.
 * Corre el enrutador de verdad con el marco, las rutas y las pantallas de la
 * app, sobre la base del dispositivo y una API simulada.
 */
import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Slot } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { SessionStore } from '@/core/auth';
import type { SaleMode } from '@/core/settings';
import type { SyncOperation } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import {
  createFakeApi,
  createFakeIdentity,
  createGrant,
  createMemorySaleModeStorage,
  createMemoryStorage,
  createMemoryUnitStorage,
  TEST_API_URL,
} from '@/core/testing';
import { resourceKeys } from '@/resources';
import { COMPACT_TEST_WIDTH, setWindowWidth, WIDE_TEST_WIDTH } from '@/ui/testing/window';

import { LOCAL_RESOURCES, ProtectedLayout } from './ProtectedLayout';
import { AppProviders, createQueryClient } from './RootLayout';
import { HomeRoute, ResourceDetailRoute, ResourceListRoute } from './routes';

/** La base local que abre el marco. */
const mockLocal: { database: TestDatabase | null } = { database: null };

jest.mock('@/core/sync/database', () => ({
  openDatabase: () => {
    if (!mockLocal.database) {
      throw new Error('La prueba no preparó su base local.');
    }
    return mockLocal.database.opened();
  },
}));

const SELL = 'ventas.venta.crear';
const SEE_PRODUCTS = 'catalogo.producto.ver';
const SEE_SALES = 'ventas.venta.ver';
const CANCEL_SALES = 'ventas.venta.cancelar';
const OWNER = [SELL, SEE_PRODUCTS, SEE_SALES, CANCEL_SALES];
const CASHIER = [SELL, SEE_PRODUCTS, SEE_SALES];

const PRODUCTS = '/catalog/products';
const HISTORY = '/sales/history';
const COMPLETED = 1;
const CANCELLED = 2;

const FOLIO = 'A-000001';
const PENDING_FOLIO = 'Folio pendiente';
const TOTAL = '$10.00';
const CHARGE = 'Cobrar';
const CONFIRM = `Cobrar ${TOTAL}`;
const CANCEL_SALE = 'Cancelar venta';
const REASON = 'Se cobró dos veces';

const DEVICE = { id: 'device-1', name: 'Caja 1', series: 'A', branch_id: 'branch-1' };
const BRANCHES = [{ id: 'branch-1', name: 'Matriz' }];

function device(): TestDatabase {
  const db = new TestDatabase(LOCAL_RESOURCES.map(([, local]) => local));
  db.tracksWrites = true;
  const active = { id_estatus_fk: 1, version: 1 };
  db.seed('ope_producto', { id: 'pencil', nombre: 'Lápiz', id_unidad_medida_fk: 1, ...active });
  db.seed('ope_variante', {
    id: 'pencil-2',
    id_producto_fk: 'pencil',
    nombre: null,
    sku: 'LAP-2',
    precio: '10.00',
    ...active,
  });
  db.seed('sis_propiedad', {
    id: 'price-rule',
    clave: 'precios_incluyen_impuesto',
    valor_predeterminado: 'si',
    ...active,
  });
  db.seed('ope_metodo_pago', {
    id: 'cash',
    nombre: 'Efectivo',
    id_tipo_metodo_pago_fk: 1,
    ...active,
  });
  db.emitStatus({ connected: true });
  return db;
}

/**
 * La API con lo que toca este recorrido: registra la venta que sube y le da
 * folio, y la cancela con su motivo. Lo que cambia en el servidor baja al
 * dispositivo cuando la prueba lo decide, como lo haría la sincronización.
 */
class Server {
  /** Las ventas registradas, por identificador. */
  readonly sales = new Map<string, { cancelled: string | null }>();
  readonly uploads: SyncOperation[][] = [];
  readonly cancellations: { id: string; body: unknown }[] = [];

  readonly routes: Record<string, FakeHandler> = {
    'POST /sync/token/': () => ({
      body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
    }),
    'GET /catalogs/': () => ({
      body: { units: [{ id: 1, key: 'pieza', name: 'Pieza', abbreviation: 'pza' }] },
    }),
    'POST /sync/upload/': ({ body }) => {
      const { operations } = body as { operations: SyncOperation[] };
      this.uploads.push(operations);
      return {
        body: {
          results: operations.map(({ key, id }) => {
            this.register(id);
            return { key, id, status: 'accepted' };
          }),
        },
      };
    },
  };

  constructor(permissions: readonly string[]) {
    const grant = createGrant(permissions);
    grant.summary.device = DEVICE;
    grant.summary.branches = BRANCHES;
    this.routes['POST /auth/refresh/'] = () => ({ body: grant });
  }

  /** Desde que la venta existe en el servidor, su dirección de cancelar responde. */
  private register(id: string): void {
    this.sales.set(id, { cancelled: null });
    this.routes[`POST /sales/${id}/cancel/`] = ({ body }) => {
      this.cancellations.push({ id, body });
      const sale = this.sales.get(id);
      if (sale) {
        sale.cancelled = (body as { reason: string }).reason;
      }
      return { body: { id, state_id: CANCELLED } };
    };
  }

  /** Baja al dispositivo cada venta como la tiene el servidor. */
  async download(db: TestDatabase): Promise<void> {
    for (const [id, sale] of this.sales) {
      await db.execute(
        `UPDATE "ope_venta" SET version = ?, folio = ?, id_estado_venta_fk = ?,
           cancelada_en = ?, motivo_cancelacion = ? WHERE id = ?`,
        sale.cancelled === null
          ? [1, FOLIO, COMPLETED, null, null, id]
          : [2, FOLIO, CANCELLED, '2026-12-25T18:00:00.000000Z', sale.cancelled, id],
      );
    }
    await localChanged();
  }
}

let client: QueryClient | null = null;

/** Avisa que la base local cambió, como hace la app cuando baja o sube algo. */
async function localChanged(): Promise<void> {
  await act(() => client?.invalidateQueries({ queryKey: resourceKeys.root }));
}

/** PowerSync sube la cola: aquí, cuando la prueba lo decide. */
async function upload(db: TestDatabase): Promise<void> {
  await waitFor(() => expect(db.connections.length).toBeGreaterThan(0));
  await act(async () => {
    await db.runUpload();
  });
  await localChanged();
}

interface Opening {
  permissions?: readonly string[];
  width?: number;
  saleMode?: SaleMode | null;
}

/** Abre la app en Productos con la sesión ligada a un dispositivo enrolado. */
async function openApp({
  permissions = OWNER,
  width = WIDE_TEST_WIDTH,
  saleMode = null,
}: Opening = {}) {
  const db = device();
  mockLocal.database = db;
  await setWindowWidth(width);
  const server = new Server(permissions);
  const api = createFakeApi(server.routes);
  const store = new SessionStore({
    baseUrl: TEST_API_URL,
    identity: createFakeIdentity(),
    storage: createMemoryStorage('refresh-0'),
    fetch: api.fetch,
  });
  await store.restore();
  const unitStorage = createMemoryUnitStorage();
  const saleModeStorage = createMemorySaleModeStorage(saleMode);
  const createClient = () => {
    client = createQueryClient();
    return client;
  };
  const app = await renderRouter(
    {
      _layout: function Root() {
        return (
          <AppProviders
            createClient={createClient}
            saleModeStorage={saleModeStorage}
            store={store}
            unitStorage={unitStorage}
          >
            <Slot />
          </AppProviders>
        );
      },
      '(app)/_layout': ProtectedLayout,
      '(app)/index': HomeRoute,
      '(app)/[module]/[resource]/index': ResourceListRoute,
      '(app)/[module]/[resource]/[id]/index': ResourceDetailRoute,
    },
    { initialUrl: PRODUCTS },
  );
  return { app, db, server, api };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const findButton = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(await findButton(name));
const heading = (name: string) => screen.findByRole('heading', { name });

/** El valor que acompaña a una etiqueta entre los datos del detalle. */
function valueOf(label: string): string {
  let pair = screen.getAllByText(label)[0].parent;
  while (pair) {
    const texts = within(pair).queryAllByText(/.+/);
    if (texts.length > 1) {
      return String(texts[1].props.children);
    }
    pair = pair.parent;
  }
  throw new Error(`«${label}» no tiene valor a la vista.`);
}

/** Agrega el lápiz, abre el cobro y confirma en efectivo exacto. */
async function chargePencil(): Promise<void> {
  await press(/^Agregar Lápiz/);
  await waitFor(() => expect(button(CHARGE)).toBeEnabled());
  await fireEvent.press(button(CHARGE));
  await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
  await fireEvent.press(button(CONFIRM));
}

/** El identificador que el cobro le dio a la única venta del dispositivo. */
async function onlySaleId(db: TestDatabase): Promise<string> {
  const sales = await db.getAll<{ id: string }>('SELECT id FROM "ope_venta"');
  expect(sales).toHaveLength(1);
  return sales[0].id;
}

const originalEnv = { ...process.env };

beforeAll(() => {
  process.env.EXPO_PUBLIC_COMPANION_ENV = 'dev';
  process.env.EXPO_PUBLIC_API_URL = 'http://api.test';
});
afterAll(() => {
  process.env = originalEnv;
});
afterEach(() => {
  client = null;
  mockLocal.database = null;
});

describe('cobrar, ver la venta en «Ventas» y cancelarla', () => {
  it.each([
    ['de la forma completa, en una pantalla ancha', WIDE_TEST_WIDTH, null],
    ['de la forma rápida, en un teléfono', COMPACT_TEST_WIDTH, 'quick'],
  ] as const)('%s', async (_name, width, saleMode) => {
    const { app, db, server } = await openApp({ width, saleMode });

    // 1. Se cobra en pantalla.
    await chargePencil();
    if (saleMode === 'quick') {
      expect(await screen.findByText(`Venta cobrada: ${TOTAL}`)).toBeOnTheScreen();
    } else {
      expect(await screen.findByText('Venta cobrada')).toBeOnTheScreen();
      await press('Nueva venta');
    }
    await waitFor(() => expect(screen.queryByRole('button', { name: CONFIRM })).toBeNull());
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
    const id = await onlySaleId(db);

    // 2. En «Ventas» está, todavía sin folio.
    await press('Ver ventas');
    expect(await heading('Ventas')).toBeOnTheScreen();
    expect(app.getPathname()).toBe(HISTORY);
    const pending = within(await findButton(PENDING_FOLIO));
    expect(pending.getByText('Por subir')).toBeOnTheScreen();
    expect(pending.getByText(TOTAL)).toBeOnTheScreen();

    // 3. Sube una sola vez y baja con su folio.
    await upload(db);
    expect(server.uploads).toHaveLength(1);
    expect(server.uploads[0]).toHaveLength(1);
    expect(server.uploads[0][0]).toMatchObject({
      table: 'ope_venta',
      action: 'create',
      id,
      payload: { expected_total: '10.00', lines: [{ variant_id: 'pencil-2' }] },
    });
    await server.download(db);
    const registered = within(await findButton(FOLIO));
    expect(registered.getByText('Completada')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: PENDING_FOLIO })).toBeNull();

    // 4. Su detalle ofrece cancelarla.
    await press(FOLIO);
    expect(await heading(FOLIO)).toBeOnTheScreen();
    expect(app.getPathname()).toBe(`${HISTORY}/${id}`);
    expect(valueOf('Estado')).toBe('Completada');
    expect(valueOf('Total')).toBe(TOTAL);

    // 5. Se cancela con su motivo, y al bajar la fila se ve cancelada.
    await fireEvent.press(button(CANCEL_SALE));
    await fireEvent.changeText(await screen.findByLabelText('Motivo (obligatorio)'), REASON);
    const confirmations = screen.getAllByRole('button', { name: CANCEL_SALE });
    await fireEvent.press(confirmations[confirmations.length - 1]);
    await waitFor(() => expect(server.cancellations).toEqual([{ id, body: { reason: REASON } }]));
    await server.download(db);

    expect(await screen.findByText('Se canceló la venta.')).toBeOnTheScreen();
    await waitFor(() => expect(valueOf('Estado')).toBe('Cancelada'));
    expect(valueOf('Motivo de la cancelación')).toBe(REASON);
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();
    // Cancelar no pasa por la cola, y la venta subió una sola vez.
    expect(db.queued).toHaveLength(0);
    expect(server.uploads).toHaveLength(1);
  });

  it('quien cobra sin permiso de cancelar ve su venta registrada, pero no puede cancelarla', async () => {
    const { db, server, api } = await openApp({ permissions: CASHIER });

    await chargePencil();
    expect(await screen.findByText('Venta cobrada')).toBeOnTheScreen();
    await press('Nueva venta');
    const id = await onlySaleId(db);
    await press('Ver ventas');
    await findButton(PENDING_FOLIO);
    await upload(db);
    await server.download(db);
    await press(FOLIO);

    expect(await heading(FOLIO)).toBeOnTheScreen();
    expect(valueOf('Estado')).toBe('Completada');
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();
    expect(api.requestsTo(`POST /sales/${id}/cancel/`)).toHaveLength(0);
  });
});
