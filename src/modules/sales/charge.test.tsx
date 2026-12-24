/**
 * El cobro, con la pantalla real de Productos, la base del dispositivo y una API
 * simulada: cuándo se puede cobrar, qué venta queda guardada en el dispositivo,
 * qué sube por `/sync/upload/` y qué pasa cuando la API la rechaza, la respuesta
 * se pierde o la sesión termina antes de que suba.
 */
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { useEffect } from 'react';

import type { Schemas, SessionGrant } from '@/core/api';
import { useSessionSummary } from '@/core/auth';
import { t } from '@/core/i18n';
import { LOCAL_RESOURCES, ResourceListRoute } from '@/core/navigation';
import type { SyncOperation } from '@/core/sync';
import { buildOperations, SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import { createGrant, createSignedInStore, renderWithApp } from '@/core/testing';
import { SaleProvider } from '@/modules/sales';
import { resourceKeys } from '@/resources';
import { Button, Text } from '@/ui';
import {
  COMPACT_TEST_WIDTH,
  EXPANDED_TEST_WIDTH,
  setWindowWidth,
  WIDE_TEST_WIDTH,
} from '@/ui/testing/window';

import { useCurrentSale } from './SaleProvider';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/catalog/products',
  useLocalSearchParams: () => ({ module: 'catalog', resource: 'products' }),
  Slot: () => null,
  Redirect: () => null,
}));

// El lector de teclado solo existe en web. Aquí se carga esa mitad, con un
// `document` simulado al que las pruebas le entregan teclas fabricadas.
jest.mock('@/ui/scanner/useKeyboardScanner', () =>
  jest.requireActual('@/ui/scanner/useKeyboardScanner.web'),
);

const SELL = 'ventas.venta.crear';
const SEE_CUSTOMERS = 'clientes.cliente.ver';
const SEE_PRODUCTS = 'catalogo.producto.ver';
const ENROLL_DEVICES = 'acceso.dispositivo.crear';
const CANCEL_SALES = 'ventas.venta.cancelar';
const SELLER = [SELL, SEE_CUSTOMERS, SEE_PRODUCTS];

const NOTEBOOK = 'Cuaderno';
const PEN = 'Pluma';
const GIFT = 'Muestra';
const REGULAR = 'Luis Normal';
const EMPTY_CART = 'El carrito está vacío';

const CASH = 'Efectivo';
const CARD = 'Tarjeta';
const TRANSFER = 'Transferencia';
const CREDIT = 'Fiado';
const CASH_TYPE = 1;
const CARD_TYPE = 2;
const TRANSFER_TYPE = 3;
const CREDIT_TYPE = 5;

const UPLOAD = 'POST /sync/upload/';
const SALES = 'POST /sales/';
const REFRESH = 'POST /auth/refresh/';
const ENROLL = 'POST /devices/';
const ATTACH = 'POST /auth/device/';

const OPEN = 'Cobrar';
const CONFIRM = 'Cobrar $58.00';
const RETRY = 'Reintentar';
const NEW_SALE = 'Nueva venta';
const FOLIO_PENDING = 'Folio pendiente: se asigna al subir la venta';
const CHARGED = 'Venta cobrada';
const REGISTERED = 'Venta registrada';
const ONE_UNATTENDED = /1 venta no se registró en el servidor/;
const ATTEND = 'Atender';
const MARK_ATTENDED = 'Dar por atendida';
const UUID = /^[0-9a-f-]{36}$/;
const SPLIT = 'Dividir el pago';
const ADD_PAYMENT = 'Agregar otro pago';
const RECEIVED = 'Recibido (obligatorio)';
const AMOUNT = 'Importe (obligatorio)';
const REFERENCE = 'Referencia';
const METHOD_FIELD = { name: 'Forma de pago (obligatorio)' };
const SETUP = 'Preparar este dispositivo';
const ASK_ADMIN = 'Pide al administrador que prepare este dispositivo para vender.';

const DEVICE = { id: 'device-1', name: 'Caja 1', series: 'A', branch_id: 'branch-1' };
const BRANCHES = [
  { id: 'branch-1', name: 'Matriz' },
  { id: 'branch-2', name: 'Centro' },
];

const LOCAL_TABLES = LOCAL_RESOURCES.map(([, local]) => local);

const ROUTES: Record<string, FakeHandler> = {
  'POST /sync/token/': () => ({
    body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
  }),
  'GET /catalogs/': () => ({
    body: { units: [{ id: 1, key: 'pieza', name: 'Pieza', abbreviation: 'pza' }] },
  }),
  'GET /customers/': () => ({
    body: { count: 1, next: null, results: [{ id: 'customer-regular', name: REGULAR }] },
  }),
  'GET /customers/customer-regular/': () => ({
    body: { id: 'customer-regular', name: REGULAR, is_vip: false, discount_rate: '0.00' },
  }),
};

interface Shop {
  /** Las formas de pago activas del negocio: nombre y tipo. */
  methods?: [string, number][];
  connected?: boolean;
  /** Si la regla de precios ya bajó: sin ella el total queda por confirmar. */
  priceRule?: boolean;
  owner?: string;
}

const ALL_METHODS: [string, number][] = [
  [TRANSFER, TRANSFER_TYPE],
  [CREDIT, CREDIT_TYPE],
  [CARD, CARD_TYPE],
  [CASH, CASH_TYPE],
];

/**
 * Lo que ya bajó al dispositivo: un cuaderno de $58.00, una pluma de $12.50, una
 * muestra gratis y las formas de pago. Lo que la app guarda queda en su cola.
 */
function shop({
  methods = ALL_METHODS,
  connected = true,
  priceRule = true,
  owner = '',
}: Shop = {}) {
  const db = new TestDatabase(LOCAL_TABLES, owner);
  db.tracksWrites = true;
  const active = { id_estatus_fk: 1, version: 1 };
  db.seed('ope_producto', {
    id: 'notebook',
    nombre: `${NOTEBOOK}${owner}`,
    id_unidad_medida_fk: 1,
    ...active,
  });
  db.seed('ope_variante', {
    id: 'lined',
    id_producto_fk: 'notebook',
    nombre: null,
    sku: 'CUA-R',
    precio: '58.00',
    ...active,
  });
  db.seed('ope_producto', { id: 'pen', nombre: PEN, id_unidad_medida_fk: 1, ...active });
  db.seed('ope_variante', {
    id: 'pen-1',
    id_producto_fk: 'pen',
    nombre: null,
    sku: 'PLU-1',
    precio: '12.50',
    ...active,
  });
  db.seed('ope_producto', { id: 'gift', nombre: GIFT, id_unidad_medida_fk: 1, ...active });
  db.seed('ope_variante', {
    id: 'gift-1',
    id_producto_fk: 'gift',
    nombre: null,
    sku: 'MUE-1',
    precio: '0.00',
    ...active,
  });
  db.seed('ope_cliente', { id: 'customer-regular', nombre: REGULAR, ...active });
  if (priceRule) {
    db.seed('sis_propiedad', {
      id: 'price-rule',
      clave: 'precios_incluyen_impuesto',
      valor_predeterminado: 'si',
      ...active,
    });
  }
  // Aunque el dispositivo las tenga en otro orden, el cobro pone primero el efectivo.
  for (const [nombre, tipo] of methods) {
    db.seed('ope_metodo_pago', {
      id: `method-${nombre.toLowerCase()}`,
      nombre,
      id_tipo_metodo_pago_fk: tipo,
      ...active,
    });
  }
  db.emitStatus({ connected });
  return db;
}

interface SessionOptions {
  permissions?: string[];
  /** Si la sesión ya está ligada a un dispositivo enrolado. */
  linked?: boolean;
  branches?: typeof BRANCHES;
}

function grant(
  { permissions = SELLER, linked = true, branches = BRANCHES }: SessionOptions = {},
  sequence = 1,
): SessionGrant {
  const made = createGrant(permissions, sequence);
  made.summary.device = linked ? DEVICE : null;
  made.summary.branches = branches;
  return made;
}

let client: QueryClient | null = null;

/** Deja avisar que la base local cambió, como hace la app cuando baja o se anota algo. */
function CacheProbe() {
  const current = useQueryClient();
  useEffect(() => {
    client = current;
  }, [current]);
  return null;
}

function refreshLocal(): void {
  void client?.invalidateQueries({ queryKey: resourceKeys.root });
}

async function localChanged(): Promise<void> {
  await act(() => client?.invalidateQueries({ queryKey: resourceKeys.root }));
}

async function renderShop(
  db: TestDatabase,
  routes: Record<string, FakeHandler> = {},
  session: SessionOptions = {},
) {
  const { store, api } = await createSignedInStore(session.permissions ?? SELLER, {
    ...ROUTES,
    [REFRESH]: () => ({ body: grant(session) }),
    ...routes,
  });
  const view = await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={refreshLocal}
      open={() => db.opened()}
      resources={LOCAL_RESOURCES}
    >
      <CacheProbe />
      <SaleProvider>
        <ResourceListRoute />
      </SaleProvider>
    </SyncProvider>,
    store,
  );
  return { api, store, view };
}

const button = (name: string) => screen.getByRole('button', { name });
const findButton = (name: string) => screen.findByRole('button', { name });
const tile = (product: string) =>
  screen.findByRole('button', { name: new RegExp(`^Agregar ${product}(, |$)`) });

async function add(product: string): Promise<void> {
  await fireEvent.press(await tile(product));
}

/** Agrega el cuaderno y espera a que se pueda cobrar. */
async function addNotebook(): Promise<void> {
  await add(NOTEBOOK);
  await waitFor(() => expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00'));
  await waitFor(() => expect(button(OPEN)).toBeEnabled());
}

async function openCharge(): Promise<void> {
  await addNotebook();
  await fireEvent.press(button(OPEN));
  await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
}

async function confirm(): Promise<void> {
  await fireEvent.press(button(CONFIRM));
}

async function chooseMethod(payment: number, name: string): Promise<void> {
  const row = within(screen.getByTestId(`charge-payment-${payment}`));
  await fireEvent.press(row.getByRole('combobox', METHOD_FIELD));
  await fireEvent.press(await screen.findByRole('radio', { name }));
}

async function typeAmount(payment: number, label: string, amount: string): Promise<void> {
  const row = within(screen.getByTestId(`charge-payment-${payment}`));
  await fireEvent.changeText(row.getByLabelText(label), amount);
}

/** Lo que la cola mandaría a la API por lo que el dispositivo tiene guardado sin subir. */
async function queuedOperations(db: TestDatabase): Promise<SyncOperation[]> {
  const operations: SyncOperation[] = [];
  for (const { crud } of db.queued) {
    operations.push(...(await buildOperations(crud, LOCAL_TABLES, 'cliente-1', db.read)));
  }
  return operations;
}

type UploadResult = Schemas['UploadResult'];

interface Rejection {
  code: string;
  message: string;
  fields?: Record<string, string[]>;
  data?: Record<string, string>;
}

const TOTAL_MISMATCH: Rejection = {
  code: 'total_distinto',
  message: 'El total de la venta ya no es el que se cobró.',
  data: { total: '60.00', expected_total: '58.00' },
};

/**
 * La API con lo que importa aquí: registra cada venta una vez y le da folio, una
 * llave repetida devuelve su primera respuesta, y un identificador que ya existe
 * con otra llave se rechaza como dato inválido en `id`.
 */
class SaleServer {
  readonly sales = new Map<string, { folio: string; payload: unknown }>();
  /** Las operaciones de cada petición que llegó, en orden. */
  readonly requests: SyncOperation[][] = [];
  private readonly answered = new Map<string, UploadResult>();
  /** Con esto rechaza las ventas nuevas. */
  rejection: Rejection | null = null;
  /** La siguiente respuesta se pierde aunque la venta ya quedó registrada. */
  losesNextResponse = false;

  readonly route: FakeHandler = ({ body }) => {
    const { operations } = body as { operations: SyncOperation[] };
    this.requests.push(JSON.parse(JSON.stringify(operations)) as SyncOperation[]);
    const results = operations.map((operation) => this.answer(operation));
    if (this.losesNextResponse) {
      this.losesNextResponse = false;
      throw new TypeError('Network request failed');
    }
    return { body: { results } };
  };

  private answer(operation: SyncOperation): UploadResult {
    const previous = this.answered.get(operation.key);
    if (previous) {
      return previous;
    }
    const result = this.register(operation);
    this.answered.set(operation.key, result);
    return result;
  }

  private register(operation: SyncOperation): UploadResult {
    const { key, id } = operation;
    const reject = (error: Rejection): UploadResult => ({
      key,
      id,
      status: 'rejected',
      error: { ...error },
    });
    if (this.sales.has(id)) {
      return reject({
        code: 'datos_invalidos',
        message: 'Revisa los datos enviados.',
        fields: { id: ['Ya existe un registro con este identificador.'] },
      });
    }
    if (this.rejection) {
      return reject(this.rejection);
    }
    const folio = `A-${String(this.sales.size + 1).padStart(6, '0')}`;
    this.sales.set(id, { folio, payload: operation.payload });
    return { key, id, status: 'accepted' };
  }

  /**
   * Lo que el dispositivo recibe al bajar: cada venta registrada llega con su
   * folio y su versión, y la que el servidor no tiene y ya no espera en la cola
   * desaparece del dispositivo.
   */
  async download(db: TestDatabase): Promise<void> {
    const waiting = new Set(db.queued.flatMap(({ crud }) => crud.map((entry) => entry.id)));
    for (const { id } of await db.getAll<{ id: string }>('SELECT id FROM "ope_venta"')) {
      const sale = this.sales.get(id);
      if (sale) {
        await db.execute('UPDATE "ope_venta" SET version = 1, folio = ? WHERE id = ?', [
          sale.folio,
          id,
        ]);
      } else if (!waiting.has(id)) {
        await db.execute('DELETE FROM "ope_venta_partida" WHERE id_venta_fk = ?', [id]);
        await db.execute('DELETE FROM "ope_venta_pago" WHERE id_venta_fk = ?', [id]);
        await db.execute('DELETE FROM "ope_venta" WHERE id = ?', [id]);
      }
    }
    await localChanged();
  }
}

/** PowerSync sube la cola: aquí, cuando la prueba lo decide. */
async function upload(db: TestDatabase): Promise<void> {
  await waitFor(() => expect(db.connections.length).toBeGreaterThan(0));
  await act(async () => {
    await db.runUpload();
    // Lo que la subida haya anotado se vuelve a leer antes de seguir.
    await client?.invalidateQueries({ queryKey: resourceKeys.root });
  });
}

/** La venta quedó cobrada y guardada: se ven sus cifras y el folio sigue pendiente. */
async function expectCharged(total: string, paid: string, change: string) {
  expect(await screen.findByText(CHARGED)).toBeOnTheScreen();
  expect(screen.getByTestId('charge-folio')).toHaveTextContent(FOLIO_PENDING);
  expect(screen.getByTestId('charge-total')).toHaveTextContent(total);
  expect(screen.getByTestId('charge-paid')).toHaveTextContent(paid);
  expect(screen.getByTestId('charge-change')).toHaveTextContent(change);
}

/** Cobra el cuaderno en efectivo exacto y deja la ventana del resultado abierta. */
async function chargeNotebook(): Promise<void> {
  await openCharge();
  await confirm();
  await expectCharged('$58.00', '$58.00', '$0.00');
}

const constancias = (db: TestDatabase) =>
  db.getAll<{ registro: string; codigo: string; estado: string }>(
    'SELECT registro, codigo, estado FROM "local_rechazo_por_atender" ORDER BY rechazado_en, id',
  );

type KeyListener = (event: KeyboardEvent) => void;

const browserGlobals = globalThis as { document?: Document };
const originalDocument = browserGlobals.document;
let keyListeners: KeyListener[] = [];

/** El mínimo de navegador que usa el lector de teclado: dónde escucha las teclas. */
function installKeyboard(): void {
  keyListeners = [];
  browserGlobals.document = {
    addEventListener: (type: string, listener: KeyListener) => {
      if (type === 'keydown') {
        keyListeners.push(listener);
      }
    },
    removeEventListener: (_type: string, listener: KeyListener) => {
      keyListeners = keyListeners.filter((kept) => kept !== listener);
    },
  } as unknown as Document;
}

/** Teclea el código y Enter fuera de todo campo, al ritmo de un lector conectado como teclado. */
async function readCode(code: string): Promise<void> {
  const READER_PACE = 8;
  let clock = 1000;
  await act(async () => {
    for (const key of [...code, 'Enter']) {
      clock += READER_PACE;
      const event = {
        key,
        timeStamp: clock,
        target: { tagName: 'BODY' },
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };
      for (const listener of keyListeners) {
        listener(event as unknown as KeyboardEvent);
      }
    }
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

beforeEach(async () => {
  jest.clearAllMocks();
  installKeyboard();
  await setWindowWidth(WIDE_TEST_WIDTH);
});

afterEach(() => {
  browserGlobals.document = originalDocument;
});

describe('cuándo se puede cobrar', () => {
  const expectBlocked = async (reason: string) => {
    await waitFor(() => expect(screen.getByTestId('charge-blocked')).toHaveTextContent(reason));
    expect(button(OPEN)).toBeDisabled();
  };

  it('con el carrito vacío no se cobra, y dice por qué', async () => {
    await renderShop(shop());
    await tile(NOTEBOOK);

    await expectBlocked('Agrega productos para cobrar.');
  });

  it('con el total por confirmar no se cobra', async () => {
    await renderShop(shop({ priceRule: false }));
    await add(NOTEBOOK);

    await expectBlocked('No se puede cobrar mientras el total esté por confirmar.');
  });

  it('con el total en $0.00 no se cobra', async () => {
    await renderShop(shop());
    await add(GIFT);

    await expectBlocked('No hay nada que cobrar: el total es $0.00.');
  });

  it('sin conexión también se cobra: la falta de conexión no bloquea', async () => {
    await renderShop(shop({ connected: false }));
    await addNotebook();

    expect(button(OPEN)).toBeEnabled();
    expect(screen.queryByTestId('charge-blocked')).toBeNull();
    expect(screen.queryByTestId('charge-device')).toBeNull();
  });

  it('si el negocio solo cobra a crédito, aquí no hay con qué cobrar', async () => {
    await renderShop(shop({ methods: [[CREDIT, CREDIT_TYPE]] }));
    await add(NOTEBOOK);

    await expectBlocked('El negocio no tiene formas de pago activas para cobrar.');
  });

  it('sin dispositivo ligado, quien no puede enrolar ve a quién pedírselo', async () => {
    await renderShop(shop(), {}, { linked: false });
    await add(NOTEBOOK);

    expect(await screen.findByText(ASK_ADMIN)).toBeOnTheScreen();
    expect(button(OPEN)).toBeDisabled();
    expect(screen.queryByRole('button', { name: SETUP })).toBeNull();
  });

  it('sin dispositivo ligado, quien puede enrolar ve cómo prepararlo', async () => {
    await renderShop(shop(), {}, { linked: false, permissions: [...SELLER, ENROLL_DEVICES] });
    await add(NOTEBOOK);

    expect(await findButton(SETUP)).toBeOnTheScreen();
    expect(screen.getByTestId('charge-device')).toHaveTextContent(
      /todavía no está preparado para vender/,
    );
    expect(screen.queryByText(ASK_ADMIN)).toBeNull();
    expect(button(OPEN)).toBeDisabled();
  });

  it.each([
    ['quien puede enrolar', [...SELLER, ENROLL_DEVICES], /todavía no está preparado para vender/],
    ['quien no puede enrolar', SELLER, /Pide al administrador/],
  ])(
    'sin conexión y sin dispositivo ligado sigue bloqueado: %s lee que prepararlo requiere conexión',
    async (_who, permissions, message) => {
      const db = shop({ connected: false });
      await renderShop(db, {}, { linked: false, permissions });
      await add(NOTEBOOK);

      await waitFor(() => expect(screen.getByTestId('charge-device')).toHaveTextContent(message));
      expect(screen.getByTestId('charge-device')).toHaveTextContent(/Prepararlo requiere conexión/);
      // Enrolar lo hace la API: sin conexión no se ofrece.
      expect(screen.queryByRole('button', { name: SETUP })).toBeNull();
      expect(button(OPEN)).toBeDisabled();
      expect(db.queued).toHaveLength(0);
    },
  );
});

describe('pago único', () => {
  it('el efectivo exacto queda listo al abrir: un toque guarda la venta, sin pedirle nada a la API', async () => {
    const db = shop();
    const { api } = await renderShop(db);
    await openCharge();

    expect(screen.getByLabelText(RECEIVED)).toHaveDisplayValue('58.00');
    expect(screen.getByTestId('charge-change')).toHaveTextContent('$0.00');
    const before = Date.now();
    await confirm();

    await expectCharged('$58.00', '$58.00', '$0.00');
    const [sale, ...others] = await queuedOperations(db);
    expect(others).toEqual([]);
    expect(sale).toEqual({
      key: expect.stringMatching(/^cliente-1:\d+$/),
      table: 'ope_venta',
      action: 'create',
      id: expect.stringMatching(UUID),
      payload: {
        occurred_at: expect.any(String),
        expected_total: '58.00',
        lines: [
          {
            id: expect.any(String),
            variant_id: 'lined',
            quantity: '1.000',
            unit_price: '58.00',
            discount: '0.00',
          },
        ],
        payments: [{ id: expect.any(String), payment_method: 'method-efectivo', amount: '58.00' }],
      },
    });
    // La hora es la del dispositivo al cobrar.
    const occurredAt = Date.parse(String(sale?.payload?.occurred_at));
    expect(occurredAt).toBeGreaterThanOrEqual(before);
    expect(occurredAt).toBeLessThanOrEqual(Date.now());
    // Cobrar ya no registra la venta en la API: sube después, por la cola.
    expect(api.requestsTo(SALES)).toHaveLength(0);
    expect(api.requestsTo(UPLOAD)).toHaveLength(0);
  });

  it('ofrece primero el efectivo y nunca el crédito', async () => {
    await renderShop(shop());
    await openCharge();

    const methods = within(screen.getByTestId('charge-methods')).getAllByRole('checkbox');

    expect(methods.map((method) => method.props.accessibilityLabel)).toEqual([
      CASH,
      CARD,
      TRANSFER,
    ]);
    expect(screen.getByRole('checkbox', { name: CASH })).toBeChecked();
  });

  it('un importe rápido llena lo recibido y dice el cambio', async () => {
    const db = shop();
    await renderShop(db);
    await openCharge();

    const quick = within(screen.getByTestId('charge-quick')).getAllByRole('button');
    expect(quick.map((amount) => amount.props.accessibilityLabel)).toEqual([
      'Exacto',
      '$60.00',
      '$100.00',
      '$200.00',
      '$500.00',
    ]);
    await fireEvent.press(button('$100.00'));

    expect(screen.getByLabelText(RECEIVED)).toHaveDisplayValue('100.00');
    expect(screen.getByTestId('charge-change')).toHaveTextContent('$42.00');
    await confirm();

    await expectCharged('$58.00', '$100.00', '$42.00');
    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      payments: [{ payment_method: 'method-efectivo', amount: '100.00' }],
    });
  });

  it('«Exacto» regresa lo recibido al total', async () => {
    await renderShop(shop());
    await openCharge();
    await fireEvent.press(button('$200.00'));

    await fireEvent.press(button('Exacto'));

    expect(screen.getByLabelText(RECEIVED)).toHaveDisplayValue('58.00');
    expect(screen.getByTestId('charge-change')).toHaveTextContent('$0.00');
  });

  it('si lo recibido no alcanza dice cuánto falta y no deja cobrar', async () => {
    const db = shop();
    await renderShop(db);
    await openCharge();

    await fireEvent.changeText(screen.getByLabelText(RECEIVED), '57.99');

    expect(screen.getByTestId('charge-missing')).toHaveTextContent('$0.01');
    expect(button(CONFIRM)).toBeDisabled();
    await confirm();
    expect(db.queued).toHaveLength(0);
  });

  it('tocar otra forma de pago cubre el total con ella, con su referencia', async () => {
    const db = shop();
    await renderShop(db);
    await openCharge();

    await fireEvent.press(screen.getByRole('checkbox', { name: CARD }));

    expect(screen.queryByLabelText(RECEIVED)).toBeNull();
    expect(screen.queryByTestId('charge-quick')).toBeNull();
    expect(screen.getByLabelText(REFERENCE)).toHaveProp('maxLength', 80);
    await fireEvent.changeText(screen.getByLabelText(REFERENCE), ' AUT 4471 ');
    await confirm();

    await expectCharged('$58.00', '$58.00', '$0.00');
    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      payments: [{ payment_method: 'method-tarjeta', amount: '58.00', reference: 'AUT 4471' }],
    });
  });

  it('la venta lleva al cliente elegido, y «Nueva venta» vacía carrito y cliente', async () => {
    const db = shop();
    await renderShop(db);
    await addNotebook();
    await fireEvent.press(screen.getByRole('combobox', { name: 'Cliente' }));
    await fireEvent.press(await screen.findByRole('radio', { name: REGULAR }));
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
    await confirm();
    await expectCharged('$58.00', '$58.00', '$0.00');

    await fireEvent.press(button(NEW_SALE));

    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      customer_id: 'customer-regular',
    });
    expect(screen.queryByText(CHARGED)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.getByRole('combobox', { name: 'Cliente' })).not.toHaveAccessibilityValue({
      text: REGULAR,
    });
    expect(button(OPEN)).toBeDisabled();
  });

  it('cerrar la ventana sin cobrar conserva el carrito', async () => {
    const db = shop();
    await renderShop(db);
    await openCharge();

    await fireEvent.press(button('Cerrar'));

    expect(screen.queryByTestId('charge-confirm')).toBeNull();
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');
    expect(db.queued).toHaveLength(0);
  });
});

describe('dividir el pago', () => {
  async function openSplit(): Promise<void> {
    await openCharge();
    await fireEvent.press(button(SPLIT));
  }

  it('reparte el total entre varias formas de pago y da cambio del efectivo', async () => {
    const db = shop();
    await renderShop(db);
    await openSplit();
    await chooseMethod(1, CARD);
    await typeAmount(1, AMOUNT, '30');
    expect(screen.getByTestId('charge-missing')).toHaveTextContent('$28.00');

    await fireEvent.press(button(ADD_PAYMENT));
    // El pago nuevo propone lo que falta.
    expect(
      within(screen.getByTestId('charge-payment-2')).getByLabelText(AMOUNT),
    ).toHaveDisplayValue('28.00');
    await chooseMethod(2, CASH);
    await typeAmount(2, RECEIVED, '50');

    expect(screen.getByTestId('charge-paid')).toHaveTextContent('$80.00');
    expect(screen.getByTestId('charge-change')).toHaveTextContent('$22.00');
    await confirm();

    await expectCharged('$58.00', '$80.00', '$22.00');
    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      payments: [
        { payment_method: 'method-tarjeta', amount: '30.00' },
        { payment_method: 'method-efectivo', amount: '50.00' },
      ],
    });
  });

  it('lo que no es efectivo no puede pasar del total', async () => {
    const db = shop();
    await renderShop(db);
    await openSplit();
    await chooseMethod(1, CARD);

    await typeAmount(1, AMOUNT, '58.01');

    expect(screen.getByText(/Solo se da cambio de lo recibido en efectivo/)).toBeOnTheScreen();
    expect(button(CONFIRM)).toBeDisabled();
    await confirm();
    expect(db.queued).toHaveLength(0);
  });

  it('cada pago es de al menos un centavo', async () => {
    await renderShop(shop());
    await openSplit();
    await fireEvent.press(button(ADD_PAYMENT));
    await chooseMethod(2, CARD);

    await typeAmount(2, AMOUNT, '0');

    expect(screen.getByText('Cada pago debe ser de al menos $0.01.')).toBeOnTheScreen();
    expect(button(CONFIRM)).toBeDisabled();
  });

  it('un pago sin forma de pago o sin importe no deja cobrar', async () => {
    await renderShop(shop());
    await openSplit();

    await fireEvent.press(button(ADD_PAYMENT));

    expect(
      screen.getByText('Indica la forma de pago y el importe de cada pago.'),
    ).toBeOnTheScreen();
    expect(button(CONFIRM)).toBeDisabled();
  });

  it('admite hasta diez pagos, y se pueden quitar', async () => {
    await renderShop(shop());
    await openSplit();

    for (let payments = 1; payments < 10; payments += 1) {
      await fireEvent.press(button(ADD_PAYMENT));
    }

    expect(screen.getByTestId('charge-payment-10')).toBeOnTheScreen();
    expect(button(ADD_PAYMENT)).toBeDisabled();

    await fireEvent.press(button('Quitar el pago 10'));

    expect(screen.queryByTestId('charge-payment-10')).toBeNull();
    expect(button(ADD_PAYMENT)).toBeEnabled();
  });

  it('la referencia es opcional, de hasta 80 caracteres, y el efectivo no la lleva', async () => {
    await renderShop(shop());
    await openSplit();

    expect(within(screen.getByTestId('charge-payment-1')).queryByLabelText(REFERENCE)).toBeNull();
    await chooseMethod(1, TRANSFER);

    expect(within(screen.getByTestId('charge-payment-1')).getByLabelText(REFERENCE)).toHaveProp(
      'maxLength',
      80,
    );
  });

  it('«Un solo pago» vuelve al cobro de un toque por el total', async () => {
    await renderShop(shop());
    await openSplit();
    await typeAmount(1, RECEIVED, '10');
    await fireEvent.press(button(ADD_PAYMENT));

    await fireEvent.press(button('Un solo pago'));

    expect(screen.queryByTestId('charge-payment-1')).toBeNull();
    expect(screen.getByLabelText(RECEIVED)).toHaveDisplayValue('58.00');
    expect(button(CONFIRM)).toBeEnabled();
  });
});

describe('la venta guardada en el dispositivo', () => {
  it('un doble toque guarda una sola venta', async () => {
    const db = shop();
    await renderShop(db);
    await openCharge();
    const write = jest.spyOn(db, 'writeTransaction');

    // Los toques llegan juntos, antes de que el botón alcance a verse ocupado.
    const { onClick } = button(CONFIRM).props as { onClick: (event: object) => void };
    await act(async () => {
      onClick({});
      onClick({});
    });

    await expectCharged('$58.00', '$58.00', '$0.00');
    // El segundo toque ni siquiera intenta guardar: fallaría por el identificador
    // repetido y diría que la venta no se guardó, cuando sí quedó.
    expect(write).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(t('sales.charge.saveFailed'))).toBeNull();
    expect(await db.getAll('SELECT id FROM "ope_venta"')).toHaveLength(1);
    expect(await db.getAll('SELECT id FROM "ope_venta_pago"')).toHaveLength(1);
    expect(await queuedOperations(db)).toHaveLength(1);
  });

  it('si el dispositivo no puede guardarla lo dice, conserva el carrito y deja intentarlo otra vez', async () => {
    const db = shop();
    await renderShop(db);
    await openCharge();
    jest.spyOn(db, 'writeTransaction').mockRejectedValueOnce(new Error('disco'));

    await confirm();

    expect(await screen.findByText(t('sales.charge.saveFailed'))).toBeOnTheScreen();
    expect(screen.queryByText(CHARGED)).toBeNull();
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');
    expect(db.queued).toHaveLength(0);

    await confirm();
    await expectCharged('$58.00', '$58.00', '$0.00');
    expect(await queuedOperations(db)).toHaveLength(1);
  });

  it('un código leído con la ventana de cobro abierta no cambia la venta que se cobra', async () => {
    await renderShop(shop());
    await addNotebook();
    // Con la ventana cerrada el lector sí agrega: la prueba lo distingue.
    await readCode('CUA-R');
    await waitFor(() => expect(screen.getByTestId('sale-total')).toHaveTextContent('$116.00'));
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button('Cobrar $116.00')).toBeEnabled());

    await readCode('CUA-R');
    await fireEvent.press(button('Cerrar'));

    expect(screen.getByTestId('sale-total')).toHaveTextContent('$116.00');
  });

  it('cada cobro nuevo lleva otro identificador y queda como otra venta por subir', async () => {
    const db = shop();
    await renderShop(db);
    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');

    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));

    const [first, second, ...others] = await queuedOperations(db);
    expect(others).toEqual([]);
    expect(second?.id).not.toBe(first?.id);
    expect(second?.key).not.toBe(first?.key);
    await waitFor(() =>
      expect(screen.getByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 2'),
    );
  });
});

describe('ventas sin conexión', () => {
  it('dos productos y dos pagos cobrados sin conexión suben al reconectar en una sola operación', async () => {
    const server = new SaleServer();
    const db = shop({ connected: false });
    const { api } = await renderShop(db, { [UPLOAD]: server.route });
    await addNotebook();
    await add(PEN);
    await waitFor(() => expect(screen.getByTestId('sale-total')).toHaveTextContent('$70.50'));
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button('Cobrar $70.50')).toBeEnabled());
    await fireEvent.press(button(SPLIT));
    await chooseMethod(1, CARD);
    await typeAmount(1, AMOUNT, '30');
    await fireEvent.changeText(
      within(screen.getByTestId('charge-payment-1')).getByLabelText(REFERENCE),
      'AUT 9',
    );
    await fireEvent.press(button(ADD_PAYMENT));
    await chooseMethod(2, CASH);
    await typeAmount(2, RECEIVED, '50');

    await fireEvent.press(button('Cobrar $70.50'));

    // Total, pagado y cambio se ven de inmediato, sin folio todavía.
    await expectCharged('$70.50', '$80.00', '$9.50');
    await fireEvent.press(button(NEW_SALE));
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(api.requestsTo(UPLOAD)).toHaveLength(0);

    await act(() => db.emitStatus({ connected: true }));
    await upload(db);

    expect(server.requests).toHaveLength(1);
    const [operation, ...others] = server.requests[0] ?? [];
    expect(others).toEqual([]);
    expect(operation).toMatchObject({
      table: 'ope_venta',
      action: 'create',
      payload: {
        expected_total: '70.50',
        lines: [
          { variant_id: 'lined', quantity: '1.000', unit_price: '58.00', discount: '0.00' },
          { variant_id: 'pen-1', quantity: '1.000', unit_price: '12.50', discount: '0.00' },
        ],
        payments: [
          { payment_method: 'method-tarjeta', amount: '30.00', reference: 'AUT 9' },
          { payment_method: 'method-efectivo', amount: '50.00' },
        ],
      },
    });
    expect(server.sales.size).toBe(1);
    expect(db.queued).toHaveLength(0);

    await server.download(db);
    await waitFor(() => expect(screen.queryByTestId('sales-to-upload')).toBeNull());
    expect(screen.queryByTestId('sales-unattended')).toBeNull();
  });

  it('con la ventana del resultado abierta, el folio aparece cuando la venta baja del servidor', async () => {
    const server = new SaleServer();
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();

    await upload(db);
    // Subió, pero mientras no baja sigue sin folio.
    expect(screen.getByTestId('charge-folio')).toHaveTextContent(FOLIO_PENDING);
    await server.download(db);

    await waitFor(() => expect(screen.getByTestId('charge-folio')).toHaveTextContent('A-000001'));
    expect(screen.getByText(REGISTERED)).toBeOnTheScreen();
    expect(screen.queryByText(CHARGED)).toBeNull();
    expect(screen.getByTestId('charge-total')).toHaveTextContent('$58.00');
  });

  it('si la respuesta se pierde y la app se cierra, al volver sube la misma operación y queda una sola venta', async () => {
    const server = new SaleServer();
    const db = shop();
    const { view } = await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();
    server.losesNextResponse = true;
    await upload(db);
    // El servidor la registró, pero el dispositivo no lo supo: sigue en la cola.
    expect(server.sales.size).toBe(1);
    expect(db.queued).toHaveLength(1);

    await view.unmount();
    db.restart();
    await renderShop(db, { [UPLOAD]: server.route });
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
    await upload(db);

    expect(server.requests).toHaveLength(2);
    expect(server.requests[1]).toEqual(server.requests[0]);
    expect(server.sales.size).toBe(1);
    expect(db.queued).toHaveLength(0);
    expect(await constancias(db)).toEqual([]);
    await server.download(db);
    await waitFor(() => expect(screen.queryByTestId('sales-to-upload')).toBeNull());
    expect(screen.queryByTestId('sales-unattended')).toBeNull();
  });

  it('el rechazo queda anotado, completo, antes de dar la transacción por atendida', async () => {
    const server = new SaleServer();
    server.rejection = TOTAL_MISMATCH;
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();
    const [sale] = await queuedOperations(db);
    const [transaction] = db.queued;
    const complete = transaction?.complete.getMockImplementation();
    let notedBeforeComplete: unknown[] = [];
    transaction?.complete.mockImplementation(async () => {
      notedBeforeComplete = await constancias(db);
      await complete?.();
    });

    await upload(db);

    expect(notedBeforeComplete).toEqual([
      { registro: sale?.id, codigo: 'total_distinto', estado: 'pendiente' },
    ]);
    expect(db.queued).toHaveLength(0);
    const [kept] = await db.getAll<{ carga: string; mensaje: string; datos: string }>(
      'SELECT carga, mensaje, datos FROM "local_rechazo_por_atender"',
    );
    expect(JSON.parse(kept?.carga ?? '')).toEqual(sale?.payload);
    expect(kept?.mensaje).toBe(TOTAL_MISMATCH.message);
    expect(JSON.parse(kept?.datos ?? '')).toEqual(TOTAL_MISMATCH.data);
  });

  it('si el servidor calcula otro total no la registra: lo dice en el resultado y queda por atender con su motivo', async () => {
    const server = new SaleServer();
    server.rejection = TOTAL_MISMATCH;
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await openCharge();
    await fireEvent.press(button('$100.00'));
    await confirm();
    await expectCharged('$58.00', '$100.00', '$42.00');

    await upload(db);

    expect(await screen.findByTestId('charge-rejected')).toHaveTextContent(
      /El servidor no registró esta venta: El total de la venta ya no es el que se cobró\./,
    );
    expect(screen.getByText('Venta sin registrar')).toBeOnTheScreen();
    expect(screen.queryByTestId('charge-folio')).toBeNull();
    expect(screen.getByText(t('sync.keptRejection'))).toBeOnTheScreen();
    expect(server.sales.size).toBe(0);

    await fireEvent.press(button(NEW_SALE));
    // Rechazada ya no espera subir: está por atender, y el aviso no se quita solo.
    expect(screen.getByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
    expect(screen.queryByTestId('sales-to-upload')).toBeNull();
    await server.download(db);
    expect(screen.getByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);

    await fireEvent.press(button(ATTEND));
    const list = within(await screen.findByTestId('unattended-dialog'));
    expect(list.getByText(/^Cobrada el \d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}$/)).toBeOnTheScreen();
    expect(list.getByText('$58.00')).toBeOnTheScreen();
    expect(list.getByText('Efectivo: $100.00')).toBeOnTheScreen();
    expect(
      list.getByText(/El servidor calcula \$60\.00 y aquí se cobraron \$58\.00/),
    ).toBeOnTheScreen();
  });

  it('«Reintentar» vuelve a encolar la misma venta, con su identificador y otra llave', async () => {
    const server = new SaleServer();
    server.rejection = { code: 'no_encontrado', message: 'La forma de pago no existe.' };
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));
    await upload(db);
    expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
    await fireEvent.press(button(ATTEND));
    expect(await screen.findByText('La forma de pago no existe.')).toBeOnTheScreen();

    // Mientras su copia local no termina de sincronizar no se puede volver a guardar.
    await fireEvent.press(button(RETRY));
    expect(await screen.findByText(t('sales.unattended.stillSyncing'))).toBeOnTheScreen();
    expect(db.queued).toHaveLength(0);

    await server.download(db);
    server.rejection = null;
    await fireEvent.press(button(RETRY));

    expect(await screen.findByText(t('sales.unattended.retried'))).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByTestId('sales-unattended')).toBeNull());
    expect(await screen.findByText('No quedan ventas por atender.')).toBeOnTheScreen();
    await fireEvent.press(button('Cerrar'));
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
    await upload(db);

    const [[first], [second]] = server.requests as [SyncOperation[], SyncOperation[]];
    expect(second?.id).toBe(first?.id);
    expect(second?.key).not.toBe(first?.key);
    expect(second?.payload).toEqual(first?.payload);
    expect(server.sales.size).toBe(1);
    // Nada se borra: la constancia queda como reintentada.
    expect(await constancias(db)).toEqual([
      { registro: first?.id, codigo: 'no_encontrado', estado: 'reintentado' },
    ]);
    await server.download(db);
    await waitFor(() => expect(screen.queryByTestId('sales-to-upload')).toBeNull());
  });

  it('si el reintento se rechaza otra vez, queda una constancia nueva por atender', async () => {
    const server = new SaleServer();
    server.rejection = TOTAL_MISMATCH;
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));
    await upload(db);
    await server.download(db);
    await fireEvent.press(await findButton(ATTEND));
    await fireEvent.press(await findButton(RETRY));
    await waitFor(() => expect(db.queued).toHaveLength(1));

    await upload(db);

    await waitFor(async () =>
      expect((await constancias(db)).map((kept) => kept.estado)).toEqual([
        'reintentado',
        'pendiente',
      ]),
    );
    await fireEvent.press(button('Cerrar'));
    expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
  });

  it('«Dar por atendida» pide confirmación, quita el aviso y conserva la constancia', async () => {
    const server = new SaleServer();
    server.rejection = TOTAL_MISMATCH;
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route }, { permissions: [...SELLER, CANCEL_SALES] });
    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));
    await upload(db);
    await server.download(db);
    await fireEvent.press(await findButton(ATTEND));

    await fireEvent.press(await findButton(MARK_ATTENDED));
    expect(await screen.findByText('¿Dar por atendida esta venta?')).toBeOnTheScreen();
    expect(screen.getByText(/La venta de \$58\.00 no quedará registrada/)).toBeOnTheScreen();
    // Cancelar no cambia nada.
    await fireEvent.press(button('Cancelar'));
    expect((await constancias(db)).map((kept) => kept.estado)).toEqual(['pendiente']);

    await fireEvent.press(await findButton(MARK_ATTENDED));
    await fireEvent.press(
      within(await screen.findByTestId('unattended-confirm')).getByRole('button', {
        name: MARK_ATTENDED,
      }),
    );

    expect(await screen.findByText(t('sales.unattended.attended'))).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByTestId('sales-unattended')).toBeNull());
    expect((await constancias(db)).map((kept) => kept.estado)).toEqual(['atendido']);
    expect(db.queued).toHaveLength(0);
    expect(server.sales.size).toBe(0);
  });

  it('sin el permiso de cancelar ventas no se ofrece darla por atendida, pero sí reintentarla', async () => {
    const server = new SaleServer();
    server.rejection = TOTAL_MISMATCH;
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));
    await upload(db);
    await fireEvent.press(await findButton(ATTEND));

    expect(await findButton(RETRY)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: MARK_ATTENDED })).toBeNull();
    expect(screen.getByText(t('sales.unattended.noPermission'))).toBeOnTheScreen();
  });

  it('si la API dice que ese identificador ya existe y la venta ya bajó con folio, se da por registrada', async () => {
    const server = new SaleServer();
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();
    const [transaction] = db.queued;
    await upload(db);
    await server.download(db);
    await waitFor(() => expect(screen.getByTestId('charge-folio')).toHaveTextContent('A-000001'));

    // La misma venta sale otra vez con otra llave, como un reenvío que perdió la suya.
    db.enqueue((transaction?.crud ?? []).map((entry) => ({ ...entry, clientId: 900 }) as never));
    await upload(db);

    expect(server.requests).toHaveLength(2);
    expect(server.requests[1]?.[0]?.key).not.toBe(server.requests[0]?.[0]?.key);
    expect(db.queued).toHaveLength(0);
    expect(await constancias(db)).toEqual([]);
    await localChanged();
    expect(screen.queryByTestId('charge-rejected')).toBeNull();
    expect(screen.queryByText(t('sync.keptRejection'))).toBeNull();
    expect(screen.getByTestId('charge-folio')).toHaveTextContent('A-000001');
    await fireEvent.press(button(NEW_SALE));
    expect(screen.queryByTestId('sales-unattended')).toBeNull();
    expect(server.sales.size).toBe(1);
  });

  it('si ese rechazo llega antes de que la venta baje, queda por atender solo hasta que baja', async () => {
    const server = new SaleServer();
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));
    const [transaction] = db.queued;
    await upload(db);
    db.enqueue((transaction?.crud ?? []).map((entry) => ({ ...entry, clientId: 900 }) as never));
    await upload(db);
    expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);

    await server.download(db);

    await waitFor(() => expect(screen.queryByTestId('sales-unattended')).toBeNull());
    expect(screen.queryByTestId('sales-to-upload')).toBeNull();
  });
});

describe('al terminar la sesión con una venta sin subir', () => {
  const FILE = 'prueba_business-1_user-1.db';

  /** Como `ProtectedLayout`: sin sesión, la pantalla y su base se desmontan. */
  function Protected({ children }: { children: ReactNode }) {
    return useSessionSummary() ? <>{children}</> : <Text>Fuera de la sesión</Text>;
  }

  /**
   * La app sin conexión. Cada apertura es otra instancia sobre el mismo archivo,
   * como `PowerSyncDatabase`. `expires` hace que la API deje de reconocer la sesión.
   */
  async function openApp(server: SaleServer) {
    const opened: TestDatabase[] = [];
    let expired = false;
    const { store } = await createSignedInStore(SELLER, {
      ...ROUTES,
      [REFRESH]: () =>
        expired
          ? { status: 401, body: { code: 'not_authenticated', message: 'Sesión cerrada.' } }
          : { body: grant() },
      'POST /auth/logout/': () => ({ status: 204 }),
      'POST /auth/exchange/': () => ({ body: grant({}, 2) }),
      [UPLOAD]: server.route,
    });
    await renderWithApp(
      <Protected>
        <SyncProvider
          dbName="prueba"
          onLocalChange={refreshLocal}
          open={(_schema, filename) => {
            const db = opened.length === 0 ? shop({ connected: false }) : sameFile(opened[0]);
            expect(filename).toBe(FILE);
            opened.push(db);
            return db.opened();
          }}
          resources={LOCAL_RESOURCES}
        >
          <CacheProbe />
          <SaleProvider>
            <ResourceListRoute />
          </SaleProvider>
        </SyncProvider>
      </Protected>,
      store,
    );
    return { store, opened, expire: () => (expired = true) };
  }

  function sameFile(first: TestDatabase | undefined): TestDatabase {
    const db = new TestDatabase(LOCAL_TABLES, FILE, first);
    db.tracksWrites = true;
    return db;
  }

  it.each([
    ['la persona sale', 'signOut', undefined],
    ['la sesión vence o se revoca', 'expire', t('auth.sessionExpired')],
  ] as const)(
    'si %s, la base se conserva con la venta, y cuando esa cuenta vuelve sube una sola vez',
    async (_name, ending, notice) => {
      const server = new SaleServer();
      const { store, opened, expire } = await openApp(server);
      await chargeNotebook();
      await fireEvent.press(button(NEW_SALE));
      const first = opened[0] as TestDatabase;

      if (ending === 'signOut') {
        await act(() => store.signOut());
      } else {
        expire();
        await act(async () => {
          await store.refresh();
        });
      }

      expect(await screen.findByText('Fuera de la sesión')).toBeOnTheScreen();
      await waitFor(() => expect(first.closed).toBe(true));
      expect(first.cleared).toBe(false);
      // La pantalla de acceso sabe cuántos cambios quedaron guardados.
      await waitFor(() =>
        expect(store.getState()).toEqual({ status: 'signedOut', notice, keptChanges: 1 }),
      );
      expect(server.requests).toHaveLength(0);

      await act(() => store.signInWithGoogle());

      expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
      expect(opened).toHaveLength(2);
      const second = opened[1] as TestDatabase;
      await act(() => second.emitStatus({ connected: true }));
      await upload(second);
      await upload(second);

      expect(server.requests).toHaveLength(1);
      expect(server.requests[0]?.[0]).toMatchObject({
        table: 'ope_venta',
        action: 'create',
        payload: { expected_total: '58.00' },
      });
      expect(server.sales.size).toBe(1);
      await server.download(second);
      await waitFor(() => expect(screen.queryByTestId('sales-to-upload')).toBeNull());
    },
  );

  it('una venta rechazada sin atender también conserva la base al salir', async () => {
    const server = new SaleServer();
    server.rejection = TOTAL_MISMATCH;
    const { store, opened } = await openApp(server);
    await chargeNotebook();
    await fireEvent.press(button(NEW_SALE));
    const first = opened[0] as TestDatabase;
    await act(() => first.emitStatus({ connected: true }));
    await upload(first);
    await server.download(first);
    expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
    expect(first.queued).toHaveLength(0);

    await act(() => store.signOut());

    await waitFor(() => expect(first.closed).toBe(true));
    expect(first.cleared).toBe(false);
    await waitFor(() => expect(store.getState()).toMatchObject({ keptChanges: 1 }));
    await act(() => store.signInWithGoogle());
    expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
  });
});

describe('al cambiar de sesión o de negocio', () => {
  /** Dos negocios, cada uno con su base y su dispositivo. */
  async function renderTwoBusinesses() {
    const second = grant({}, 2);
    second.summary.business = { ...second.summary.business, id: 'business-2' };
    second.summary.session_id = 'session-2';
    const grants: Record<string, SessionGrant> = {
      'business-1': grant({}, 3),
      'business-2': second,
    };
    const byFile: Record<string, TestDatabase> = {
      'prueba_business-1_user-1.db': shop({ owner: ' Uno' }),
      'prueba_business-2_user-1.db': shop({ owner: ' Dos' }),
    };
    const { store, api } = await createSignedInStore(SELLER, {
      ...ROUTES,
      [REFRESH]: () => ({ body: grant() }),
      'POST /auth/switch/': (request) => ({
        body: grants[(request.body as { tenant_id: string }).tenant_id],
      }),
    });
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={refreshLocal}
        open={(_schema, filename) => (byFile[filename] as TestDatabase).opened()}
        resources={LOCAL_RESOURCES}
      >
        <CacheProbe />
        <SaleProvider>
          <ResourceListRoute />
        </SaleProvider>
      </SyncProvider>,
      store,
    );
    const [one, two] = Object.values(byFile) as [TestDatabase, TestDatabase];
    return { store, api, one, two };
  }

  async function openChargeOf(product: string): Promise<void> {
    await add(product);
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
  }

  it('la ventana de cobro abierta no pasa al otro negocio', async () => {
    const { store, one, two } = await renderTwoBusinesses();
    await openChargeOf(`${NOTEBOOK} Uno`);

    await act(() => store.switchBusiness('business-2'));

    expect(await tile(`${NOTEBOOK} Dos`)).toBeOnTheScreen();
    expect(screen.queryByTestId('charge-confirm')).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(one.queued).toHaveLength(0);
    expect(two.queued).toHaveLength(0);
  });

  it('la venta sin subir de un negocio se queda en su base: en el otro no aparece, y al volver sigue ahí', async () => {
    const { store, one, two } = await renderTwoBusinesses();
    await openChargeOf(`${NOTEBOOK} Uno`);
    await confirm();
    await expectCharged('$58.00', '$58.00', '$0.00');

    await act(() => store.switchBusiness('business-2'));

    expect(await tile(`${NOTEBOOK} Dos`)).toBeOnTheScreen();
    // Ni el resultado del cobro ni la venta pendiente pasan al otro negocio.
    expect(screen.queryByText(CHARGED)).toBeNull();
    expect(screen.queryByTestId('sales-to-upload')).toBeNull();
    expect(one.queued).toHaveLength(1);
    expect(one.closed).toBe(true);
    expect(one.cleared).toBe(false);
    expect(two.queued).toHaveLength(0);

    await act(() => store.switchBusiness('business-1'));

    expect(await tile(`${NOTEBOOK} Uno`)).toBeOnTheScreen();
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
  });

  it('el cobro abierto es de una persona en un negocio, aunque la pantalla siga montada', async () => {
    // Sin la base del dispositivo nada desmonta la pantalla al cambiar de sesión.
    function Probe() {
      const { charging, setCharging } = useCurrentSale();
      return (
        <>
          <Button label="Empezar" onPress={() => setCharging(true)} />
          <Text testID="probe">{String(charging)}</Text>
        </>
      );
    }
    const next = grant({}, 2);
    next.summary.business = { ...next.summary.business, id: 'business-2' };
    const { store } = await createSignedInStore(SELLER, {
      ...ROUTES,
      'POST /auth/switch/': () => ({ body: next }),
    });
    await renderWithApp(
      <SaleProvider>
        <Probe />
      </SaleProvider>,
      store,
    );
    await fireEvent.press(button('Empezar'));
    expect(screen.getByTestId('probe')).toHaveTextContent('true');

    await act(() => store.switchBusiness('business-2'));

    expect(screen.getByTestId('probe')).toHaveTextContent('false');
  });
});

describe('según el ancho', () => {
  it('con lugar, «Cobrar» va bajo los totales del carrito al costado', async () => {
    await renderShop(shop());
    await tile(NOTEBOOK);

    expect(screen.getByTestId('sale-total')).toBeOnTheScreen();
    expect(button(OPEN)).toBeOnTheScreen();
  });

  it.each([
    ['un teléfono', COMPACT_TEST_WIDTH],
    ['una tableta angosta', EXPANDED_TEST_WIDTH],
  ])('en %s «Cobrar» va en el pie del carrito, que se cierra al cobrar', async (_name, width) => {
    await setWindowWidth(width);
    const db = shop();
    await renderShop(db);
    await add(NOTEBOOK);
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();

    await fireEvent.press(await findButton('Carrito (1) · $58.00'));
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));

    // Una ventana no queda sobre otra: el carrito se cerró.
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
    expect(screen.queryByTestId('sale-total')).toBeNull();
    await confirm();
    await expectCharged('$58.00', '$58.00', '$0.00');
    await fireEvent.press(button(NEW_SALE));

    expect(db.queued).toHaveLength(1);
    expect(await findButton('Carrito')).toBeOnTheScreen();
    // La venta por subir se ve junto a la barra, sin abrir el carrito.
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
  });

  it('en angosto el motivo del bloqueo también se ve en el pie del carrito', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderShop(shop());
    await add(GIFT);

    await fireEvent.press(await findButton('Carrito (1) · $0.00'));

    await waitFor(() =>
      expect(screen.getByTestId('charge-blocked')).toHaveTextContent(/No hay nada que cobrar/),
    );
    expect(button(OPEN)).toBeDisabled();
  });

  it('en angosto el aviso de ventas por atender queda sobre la barra del carrito y abre su ventana', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    const server = new SaleServer();
    server.rejection = TOTAL_MISMATCH;
    const db = shop();
    await renderShop(db, { [UPLOAD]: server.route });
    await add(NOTEBOOK);
    await fireEvent.press(await findButton('Carrito (1) · $58.00'));
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
    await confirm();
    await expectCharged('$58.00', '$58.00', '$0.00');
    await fireEvent.press(button(NEW_SALE));
    await upload(db);

    expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
    await fireEvent.press(button(ATTEND));

    expect(await screen.findByTestId('unattended-dialog')).toBeOnTheScreen();
  });
});

describe('preparar este dispositivo', () => {
  const ADMIN = [...SELLER, ENROLL_DEVICES];
  const NAME = 'Nombre del dispositivo (obligatorio)';
  const SERIES = 'Serie de los folios (obligatorio)';
  const BRANCH = { name: 'Sucursal (obligatorio)' };
  const SUBMIT = 'Preparar';

  const enrolled: FakeHandler = () => ({
    status: 201,
    body: { ...DEVICE, platform: 'android', credential: 'secreta-1' },
  });

  async function openSetup(routes: Record<string, FakeHandler>, branches = BRANCHES) {
    const rendered = await renderShop(shop(), routes, {
      linked: false,
      permissions: ADMIN,
      branches,
    });
    await add(NOTEBOOK);
    await fireEvent.press(await findButton(SETUP));
    return rendered;
  }

  async function fill(branch: string | null = 'Centro'): Promise<void> {
    await fireEvent.changeText(screen.getByLabelText(NAME), ' Caja 1 ');
    await fireEvent.changeText(screen.getByLabelText(SERIES), ' A ');
    if (branch) {
      await fireEvent.press(screen.getByRole('combobox', BRANCH));
      await fireEvent.press(await screen.findByRole('radio', { name: branch }));
    }
  }

  it('enrola el equipo con su nombre, sucursal y serie, y deja cobrar', async () => {
    const { api } = await openSetup({
      [ENROLL]: enrolled,
      [ATTACH]: () => ({ body: grant({ permissions: ADMIN }, 3) }),
    });
    expect(button(SUBMIT)).toBeDisabled();

    await fill();
    await fireEvent.press(button(SUBMIT));

    expect(await screen.findByText('Este dispositivo quedó listo para vender.')).toBeOnTheScreen();
    expect(api.requestsTo(ENROLL)[0]?.body).toEqual({
      name: 'Caja 1',
      branch_id: 'branch-2',
      series: 'A',
      platform: 'android',
    });
    expect(screen.queryByLabelText(NAME)).toBeNull();
    expect(screen.queryByTestId('charge-device')).toBeNull();
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
  });

  it('con una sola sucursal no hay nada que elegir', async () => {
    const { api } = await openSetup(
      { [ENROLL]: enrolled, [ATTACH]: () => ({ body: grant({ permissions: ADMIN }, 3) }) },
      [{ id: 'branch-1', name: 'Matriz' }],
    );

    await fill(null);
    await fireEvent.press(button(SUBMIT));

    await waitFor(() =>
      expect(api.requestsTo(ENROLL)[0]?.body).toMatchObject({ branch_id: 'branch-1' }),
    );
  });

  it('los límites de nombre y serie son los de la API', async () => {
    await openSetup({});

    expect(screen.getByLabelText(NAME)).toHaveProp('maxLength', 100);
    expect(screen.getByLabelText(SERIES)).toHaveProp('maxLength', 10);
  });

  it('si la API rechaza un dato, lo dice en su campo y deja corregir', async () => {
    const { api } = await openSetup({
      [ENROLL]: () => ({
        status: 400,
        body: {
          code: 'validation_error',
          message: 'Revisa los datos.',
          fields: { series: ['Ya hay un dispositivo con esa serie.'] },
        },
      }),
    });

    await fill();
    await fireEvent.press(button(SUBMIT));

    expect(await screen.findByText('Ya hay un dispositivo con esa serie.')).toBeOnTheScreen();
    expect(screen.getByLabelText(NAME)).toHaveDisplayValue(' Caja 1 ');
    expect(api.requestsTo(ATTACH)).toHaveLength(0);
    expect(button(OPEN)).toBeDisabled();
  });

  it('si el equipo quedó enrolado pero la sesión no se ligó, reintenta sin enrolar otra vez', async () => {
    let attaches = false;
    const { api } = await openSetup({
      [ENROLL]: enrolled,
      [ATTACH]: () =>
        attaches
          ? { body: grant({ permissions: ADMIN }, 3) }
          : { status: 500, body: { code: 'error', message: 'Error interno.' } },
    });
    await fill();

    await fireEvent.press(button(SUBMIT));

    expect(await screen.findByText(/no se pudo ligar tu sesión/)).toBeOnTheScreen();
    expect(screen.queryByLabelText(NAME)).toBeNull();
    attaches = true;
    await fireEvent.press(button(RETRY));

    expect(await screen.findByText('Este dispositivo quedó listo para vender.')).toBeOnTheScreen();
    expect(api.requestsTo(ENROLL)).toHaveLength(1);
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
  });

  it('cerrar sin preparar deja todo como estaba', async () => {
    const { api } = await openSetup({ [ENROLL]: enrolled });

    await fireEvent.press(button('Cerrar'));

    expect(screen.queryByLabelText(NAME)).toBeNull();
    expect(api.requestsTo(ENROLL)).toHaveLength(0);
    expect(await findButton(SETUP)).toBeOnTheScreen();
  });
});
