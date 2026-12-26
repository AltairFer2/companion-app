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
import type { SaleMode } from '@/core/settings';
import type { SyncOperation } from '@/core/sync';
import { buildOperations, SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import {
  createGrant,
  createMemorySaleModeStorage,
  createSignedInStore,
  renderWithApp,
} from '@/core/testing';
import { SaleProvider } from '@/modules/sales';
import { resourceKeys } from '@/resources';
import { Button, Text } from '@/ui';
import { expectToastOnTop } from '@/ui/testing/toast';
import {
  COMPACT_TEST_WIDTH,
  EXPANDED_TEST_WIDTH,
  setWindowWidth,
  WIDE_TEST_WIDTH,
} from '@/ui/testing/window';

import { CREDIT_RESULT_WAIT } from './ChargeDialog';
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
  /** La forma de vender que el equipo recuerda; sin ella, la de fábrica. */
  saleMode: SaleMode | null = null,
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
    undefined,
    createMemorySaleModeStorage(saleMode),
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
    // Arriba: abajo taparía la barra del carrito, que es donde se atiende.
    expectToastOnTop();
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
    expectToastOnTop();
    expect(db.queued).toHaveLength(0);

    await server.download(db);
    server.rejection = null;
    await fireEvent.press(button(RETRY));

    expect(await screen.findByText(t('sales.unattended.retried'))).toBeOnTheScreen();
    expectToastOnTop();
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
    expectToastOnTop();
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
  async function renderTwoBusinesses(saleMode: SaleMode | null = null) {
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
      undefined,
      createMemorySaleModeStorage(saleMode),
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

  it('la venta rápida es del equipo: sigue en el otro negocio, con el carrito vacío y sin nada que cobrar', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    const { store, one, two } = await renderTwoBusinesses('quick');
    await add(`${NOTEBOOK} Uno`);
    await waitFor(() => expect(button(OPEN)).toBeEnabled());

    await act(() => store.switchBusiness('business-2'));

    const next = await tile(`${NOTEBOOK} Dos`);
    expect(next.props.accessibilityLabel).not.toMatch(/en el carrito$/);
    expect(await findButton('Carrito')).toBeOnTheScreen();
    // La barra sigue cobrando, que es de la venta rápida, pero no lo del otro negocio.
    expect(button(OPEN)).toBeDisabled();
    expect(screen.getByTestId('charge-blocked')).toHaveTextContent('Agrega productos para cobrar.');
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
    // Arriba: abajo taparía «Cobrar», que acaba de quedar disponible en la barra.
    expectToastOnTop();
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

const SEE_CREDIT = 'finanzas.credito.ver';
const CONFIGURE_CREDIT = 'clientes.credito.configurar';
const EDIT_CUSTOMERS = 'clientes.cliente.editar';
const CASHIER = [...SELLER, SEE_CREDIT];
const MANAGER = [...CASHIER, CONFIGURE_CREDIT, EDIT_CUSTOMERS];

const ACCOUNT = 'GET /credit-accounts/customer-regular/';
const CUSTOMER = 'GET /customers/customer-regular/';
const SAVE_CUSTOMER = 'PATCH /customers/customer-regular/';

const REGISTERING = 'Registrando la venta…';
const NUMBER_OF_PAYMENTS = 'Número de pagos (obligatorio)';
const FREQUENCY = { name: 'Cada cuándo paga (obligatorio)' };
const DEADLINE = 'Fecha límite (obligatorio)';
const RATE = 'Tasa (obligatorio)';
const WEEKLY = 'Semanal';
const BY_DEADLINE = 'Fecha límite';
const CONFIGURE = 'Configurar crédito';
const ADJUST = 'Ajustar crédito';
const CAN_BUY_ON_CREDIT = 'Puede comprar a crédito';
const CREDIT_LIMIT = 'Límite de crédito';
const CUSTOMER_RATE = 'Tasa de sus créditos';
const NEEDS_CONNECTION =
  'La venta a crédito necesita conexión. Quita el pago a crédito o espera a que vuelva.';
const NOT_ENABLED = 'Este cliente no tiene el crédito activo.';
const OVER_LIMIT: Rejection = {
  code: 'limite_de_credito_excedido',
  message: 'El crédito de $63.80 rebasa el límite de Luis Normal: le quedan $60.00.',
};

/**
 * La API con el crédito de un cliente: si puede deber, hasta cuánto, con qué
 * tasa y cuánto debe ya. La cuenta se contesta con lo que haya en ese momento.
 */
class CreditDesk {
  enabled = true;
  limit = '1000.00';
  rate = '10.00';
  balance = '0.00';
  version = 3;
  /** La consulta de la cuenta falla como cuando no hay red. */
  unreachable = false;

  private customer() {
    return {
      id: 'customer-regular',
      version: this.version,
      name: REGULAR,
      is_vip: false,
      discount_rate: '0.00',
      credit_enabled: this.enabled,
      credit_limit: this.limit,
      credit_rate: this.rate,
    };
  }

  readonly routes: Record<string, FakeHandler> = {
    'GET /catalogs/': () => ({
      body: {
        units: [{ id: 1, key: 'pieza', name: 'Pieza', abbreviation: 'pza' }],
        credit_term_types: [
          { id: 1, key: 'pagos', name: 'En pagos' },
          { id: 2, key: 'fecha_limite', name: BY_DEADLINE },
        ],
        payment_frequencies: [
          { id: 1, key: 'semanal', name: WEEKLY },
          { id: 2, key: 'quincenal', name: 'Quincenal' },
          { id: 3, key: 'mensual', name: 'Mensual' },
        ],
      },
    }),
    [ACCOUNT]: () => {
      if (this.unreachable) {
        throw new TypeError('Network request failed');
      }
      if (!this.enabled) {
        return { status: 404, body: { code: 'no_encontrado', message: 'No encontrado.' } };
      }
      const limited = Number(this.limit) > 0;
      return {
        body: {
          id: 'customer-regular',
          name: REGULAR,
          credit_limit: this.limit,
          credit_rate: this.rate,
          active_credits: Number(this.balance) > 0 ? 1 : 0,
          balance: this.balance,
          available: limited ? (Number(this.limit) - Number(this.balance)).toFixed(2) : null,
        },
      };
    },
    [CUSTOMER]: () => ({ body: this.customer() }),
    [SAVE_CUSTOMER]: ({ body }) => {
      const sent = body as {
        credit_enabled?: boolean;
        credit_limit?: string;
        credit_rate?: string;
      };
      this.enabled = sent.credit_enabled ?? this.enabled;
      this.limit = sent.credit_limit ?? this.limit;
      this.rate = sent.credit_rate ?? this.rate;
      this.version += 1;
      return { body: this.customer() };
    },
  };
}

async function chooseCustomer(): Promise<void> {
  await fireEvent.press(screen.getByRole('combobox', { name: 'Cliente' }));
  await fireEvent.press(await screen.findByRole('radio', { name: REGULAR }));
  await waitFor(() => expect(button(OPEN)).toBeEnabled());
}

/** Abre el cobro del cuaderno, con el cliente elegido, y toca la forma de pago a crédito. */
async function openOnCredit({ customer = true } = {}): Promise<void> {
  await addNotebook();
  if (customer) {
    await chooseCustomer();
  }
  await fireEvent.press(button(OPEN));
  await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
  await fireEvent.press(screen.getByRole('checkbox', { name: CREDIT }));
}

/** Acuerda el plazo en pagos: cuántos y cada cuándo. */
async function agreePayments(count: string, frequency = WEEKLY): Promise<void> {
  await fireEvent.changeText(await screen.findByLabelText(NUMBER_OF_PAYMENTS), count);
  await fireEvent.press(screen.getByRole('combobox', FREQUENCY));
  await fireEvent.press(await screen.findByRole('radio', { name: frequency }));
}

/** Acuerda el plazo con una sola fecha límite. */
async function agreeDeadline(date: string): Promise<void> {
  await fireEvent.press(await screen.findByRole('radio', { name: BY_DEADLINE }));
  await fireEvent.changeText(await screen.findByLabelText(DEADLINE), date);
}

const expectPreview = async (financed: string, interest: string, total: string) => {
  await waitFor(() => expect(screen.getByTestId('credit-total')).toHaveTextContent(total));
  expect(screen.getByTestId('credit-financed')).toHaveTextContent(financed);
  expect(screen.getByTestId('credit-interest')).toHaveTextContent(interest);
};

const blocked = () => screen.findByTestId('credit-blocked');
/** Los avisos llevan su icono, y algunos su botón: se compara lo que dicen. */
const PART = { exact: false };

/** Lo único falso del reloj es el día: las esperas y los temporizadores siguen siendo reales. */
function setToday(today: Date): void {
  jest.useFakeTimers({
    now: today,
    doNotFake: [
      'cancelAnimationFrame',
      'cancelIdleCallback',
      'clearImmediate',
      'clearInterval',
      'clearTimeout',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'requestIdleCallback',
      'setImmediate',
      'setInterval',
      'setTimeout',
    ],
  });
}

describe('cobro a crédito', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('a quién se le ofrece', () => {
    it('quien ve los créditos lo tiene al final de las formas de pago', async () => {
      const desk = new CreditDesk();
      await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openCharge();

      const methods = within(screen.getByTestId('charge-methods')).getAllByRole('checkbox');

      expect(methods.map((method) => method.props.accessibilityLabel)).toEqual([
        CASH,
        CARD,
        TRANSFER,
        CREDIT,
      ]);
      // Lo que queda listo al abrir sigue siendo el efectivo.
      expect(screen.getByRole('checkbox', { name: CASH })).toBeChecked();
      expect(screen.queryByTestId('charge-credit')).toBeNull();
    });

    it('ofrece todas las formas de pago a crédito del negocio', async () => {
      const desk = new CreditDesk();
      const methods: [string, number][] = [...ALL_METHODS, ['Apartado', CREDIT_TYPE]];
      await renderShop(shop({ methods }), desk.routes, { permissions: CASHIER });
      await openCharge();

      const offered = within(screen.getByTestId('charge-methods')).getAllByRole('checkbox');

      expect(offered.map((method) => method.props.accessibilityLabel)).toEqual([
        CASH,
        CARD,
        TRANSFER,
        'Apartado',
        CREDIT,
      ]);
    });

    it('sin cliente elegido dice que hace falta, no consulta nada y no deja cobrar', async () => {
      const desk = new CreditDesk();
      const db = shop();
      const { api } = await renderShop(db, desk.routes, { permissions: CASHIER });

      await openOnCredit({ customer: false });

      expect(await blocked()).toHaveTextContent('Elige un cliente para vender a crédito.', PART);
      expect(button(CONFIRM)).toBeDisabled();
      // Sin cliente no hay cuenta que pedir, ni a esa ruta ni a ninguna parecida.
      expect(
        api.requests.filter((request) => request.path.startsWith('/credit-accounts/')),
      ).toHaveLength(0);
      // Volver al efectivo deja cobrar como siempre.
      await fireEvent.press(screen.getByRole('checkbox', { name: CASH }));
      expect(screen.queryByTestId('charge-credit')).toBeNull();
      expect(button(CONFIRM)).toBeEnabled();
    });

    it('si el negocio solo cobra a crédito, quien ve los créditos sí puede cobrar', async () => {
      const desk = new CreditDesk();
      await renderShop(shop({ methods: [[CREDIT, CREDIT_TYPE]] }), desk.routes, {
        permissions: CASHIER,
      });
      await addNotebook();
      await chooseCustomer();
      await fireEvent.press(button(OPEN));

      expect(await screen.findByTestId('credit-limit')).toHaveTextContent('$1,000.00');
      expect(screen.getByRole('checkbox', { name: CREDIT })).toBeChecked();
    });
  });

  describe('la cuenta del cliente', () => {
    it('al elegir el crédito pide la cuenta a la API y dice límite, lo que debe y lo que le queda', async () => {
      const desk = new CreditDesk();
      desk.balance = '250.00';
      const { api } = await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await addNotebook();
      await chooseCustomer();
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      // Mientras no se elige el crédito no se le pregunta nada a la API.
      expect(api.requestsTo(ACCOUNT)).toHaveLength(0);

      await fireEvent.press(screen.getByRole('checkbox', { name: CREDIT }));

      expect(await screen.findByTestId('credit-limit')).toHaveTextContent('$1,000.00');
      expect(screen.getByTestId('credit-balance')).toHaveTextContent('$250.00');
      expect(screen.getByTestId('credit-available')).toHaveTextContent('$750.00');
      expect(api.requestsTo(ACCOUNT)).toHaveLength(1);
      // Falta acordar el plazo: todavía no se cobra.
      expect(button(CONFIRM)).toBeDisabled();
    });

    it('cada vez que se elige el crédito la cuenta se pide de nuevo: no se guarda', async () => {
      const desk = new CreditDesk();
      const { api } = await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openOnCredit();
      expect(await screen.findByTestId('credit-balance')).toHaveTextContent('$0.00');

      await fireEvent.press(screen.getByRole('checkbox', { name: CASH }));
      desk.balance = '400.00';
      await fireEvent.press(screen.getByRole('checkbox', { name: CREDIT }));

      await waitFor(() =>
        expect(screen.getByTestId('credit-balance')).toHaveTextContent('$400.00'),
      );
      expect(api.requestsTo(ACCOUNT)).toHaveLength(2);
    });

    it('un límite en cero es «Sin límite»', async () => {
      const desk = new CreditDesk();
      desk.limit = '0.00';
      await renderShop(shop(), desk.routes, { permissions: CASHIER });

      await openOnCredit();

      expect(await screen.findByTestId('credit-limit')).toHaveTextContent('Sin límite');
      expect(screen.getByTestId('credit-available')).toHaveTextContent('Sin límite');
    });

    it('si la consulta falla lo dice y deja intentarla otra vez', async () => {
      const desk = new CreditDesk();
      desk.unreachable = true;
      const { api } = await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openOnCredit();

      expect(await blocked()).toHaveTextContent(
        'No se pudo consultar el crédito del cliente.',
        PART,
      );
      expect(button(CONFIRM)).toBeDisabled();

      desk.unreachable = false;
      await fireEvent.press(within(await blocked()).getByRole('button', { name: RETRY }));

      expect(await screen.findByTestId('credit-limit')).toHaveTextContent('$1,000.00');
      expect(api.requestsTo(ACCOUNT)).toHaveLength(2);
    });
  });

  describe('cliente sin crédito activo', () => {
    it('quien no configura el crédito ve a quién pedírselo y no puede cobrar', async () => {
      const desk = new CreditDesk();
      desk.enabled = false;
      await renderShop(shop(), desk.routes, { permissions: CASHIER });

      await openOnCredit();

      expect(await blocked()).toHaveTextContent(
        `${NOT_ENABLED} Pide a un gerente que active el crédito de este cliente.`,
        PART,
      );
      expect(screen.queryByRole('button', { name: CONFIGURE })).toBeNull();
      expect(button(CONFIRM)).toBeDisabled();
    });

    it('quien lo configura lo activa en la misma ventana, y el cobro conserva carrito y pagos', async () => {
      const desk = new CreditDesk();
      desk.enabled = false;
      desk.limit = '0.00';
      desk.rate = '0.00';
      const db = shop();
      const { api } = await renderShop(db, desk.routes, { permissions: MANAGER });
      await addNotebook();
      await chooseCustomer();
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await fireEvent.press(button(SPLIT));
      await typeAmount(1, RECEIVED, '20');
      await fireEvent.press(button(ADD_PAYMENT));
      await chooseMethod(2, CREDIT);
      expect(await blocked()).toHaveTextContent(NOT_ENABLED, PART);

      await fireEvent.press(button(CONFIGURE));

      // Es la misma ventana, con los campos de crédito del cliente y nada más.
      expect(await screen.findByText('Crédito del cliente')).toBeOnTheScreen();
      expect(screen.queryByTestId('charge-confirm')).toBeNull();
      expect(screen.queryByLabelText('Nombre (obligatorio)')).toBeNull();
      await fireEvent(
        await screen.findByRole('switch', { name: CAN_BUY_ON_CREDIT }),
        'valueChange',
        true,
      );
      await fireEvent.changeText(await screen.findByLabelText(CREDIT_LIMIT), '500');
      await fireEvent.changeText(screen.getByLabelText(CUSTOMER_RATE), '10');
      await fireEvent.press(button('Guardar'));

      // De vuelta en el cobro, con lo capturado y la cuenta recién configurada.
      expect(await screen.findByTestId('credit-limit')).toHaveTextContent('$500.00');
      expect(api.requestsTo(SAVE_CUSTOMER).map((request) => request.body)).toEqual([
        { credit_enabled: true, credit_limit: '500.00', credit_rate: '10.00', version: 3 },
      ]);
      expect(
        within(screen.getByTestId('charge-payment-1')).getByLabelText(RECEIVED),
      ).toHaveDisplayValue('20.00');
      expect(screen.getByTestId('charge-credit-amount')).toHaveTextContent('$38.00');
      expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');
      expect(screen.getByLabelText(RATE)).toHaveDisplayValue('10');
      expect(db.queued).toHaveLength(0);
    });

    it('cancelar la configuración regresa al cobro sin cambiar nada', async () => {
      const desk = new CreditDesk();
      desk.enabled = false;
      const { api } = await renderShop(shop(), desk.routes, { permissions: MANAGER });
      await openOnCredit();
      await fireEvent.press(await findButton(CONFIGURE));
      await screen.findByRole('switch', { name: CAN_BUY_ON_CREDIT });

      await fireEvent.press(button('Cancelar'));

      expect(await blocked()).toHaveTextContent(NOT_ENABLED, PART);
      expect(screen.getByRole('checkbox', { name: CREDIT })).toBeChecked();
      expect(api.requestsTo(SAVE_CUSTOMER)).toHaveLength(0);
    });

    it('quien configura también ajusta el crédito de un cliente que ya lo tiene', async () => {
      const desk = new CreditDesk();
      desk.limit = '60.00';
      await renderShop(shop(), desk.routes, { permissions: MANAGER });
      await openOnCredit();
      await agreePayments('4');
      await fireEvent.changeText(await screen.findByLabelText(RATE), '5');
      expect(await screen.findByTestId('credit-over-limit')).toBeOnTheScreen();

      await fireEvent.press(button(ADJUST));
      await fireEvent.changeText(await screen.findByLabelText(CREDIT_LIMIT), '200');
      await fireEvent.changeText(screen.getByLabelText(CUSTOMER_RATE), '12');
      await fireEvent.press(button('Guardar'));

      expect(await screen.findByTestId('credit-limit')).toHaveTextContent('$200.00');
      // La tasa escrita para esta venta deja su lugar a la que el cliente tiene ahora.
      expect(screen.getByLabelText(RATE)).toHaveDisplayValue('12');
      await expectPreview('$58.00', '$6.96', '$64.96');
      // El plazo acordado sigue ahí, y ahora sí cabe.
      expect(screen.getByLabelText(NUMBER_OF_PAYMENTS)).toHaveDisplayValue('4');
      await waitFor(() => expect(screen.queryByTestId('credit-over-limit')).toBeNull());
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
    });

    it('quien no configura no tiene cómo ajustar el crédito', async () => {
      const desk = new CreditDesk();
      await renderShop(shop(), desk.routes, { permissions: CASHIER });

      await openOnCredit();

      expect(await screen.findByTestId('credit-limit')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: ADJUST })).toBeNull();
      expect(screen.queryByRole('button', { name: CONFIGURE })).toBeNull();
    });
  });

  describe('lo que se va a deber', () => {
    it('antes de cobrar dice lo financiado, el interés, el total y el calendario de pagos', async () => {
      setToday(new Date(2027, 0, 2, 10, 30));
      const desk = new CreditDesk();
      await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openOnCredit();
      // Sin plazo no hay nada que mostrar, y dice qué falta.
      expect(await screen.findByTestId('credit-problem')).toHaveTextContent(
        'Indica el número de pagos, de 1 a 60.',
        PART,
      );
      expect(screen.queryByTestId('credit-preview')).toBeNull();

      await agreePayments('4');

      await expectPreview('$58.00', '$5.80', '$63.80');
      expect(screen.getByText('Interés (10 %)')).toBeOnTheScreen();
      expect(screen.getByTestId('credit-schedule')).toHaveTextContent(
        '4 pagos de $15.95: el primero el 09/01/2027 y el último el 30/01/2027.',
      );
      expect(screen.queryByTestId('credit-problem')).toBeNull();
      expect(button(CONFIRM)).toBeEnabled();
    });

    it('los centavos que no se reparten parejo van en el último pago', async () => {
      setToday(new Date(2027, 0, 31, 9));
      const desk = new CreditDesk();
      await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openOnCredit();

      await agreePayments('3', 'Mensual');

      await expectPreview('$58.00', '$5.80', '$63.80');
      // Mensual desde un día 31: cae en el último día de los meses más cortos.
      expect(screen.getByTestId('credit-schedule')).toHaveTextContent(
        '3 pagos: 2 de $21.26 y el último de $21.28. El primero el 28/02/2027 y el último el 30/04/2027.',
      );
    });

    it('con fecha límite es un solo pago ese día, y no acepta una fecha pasada ni mal escrita', async () => {
      setToday(new Date(2027, 0, 2, 10, 30));
      const desk = new CreditDesk();
      await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openOnCredit();

      await agreeDeadline('15/02');
      expect(await screen.findByTestId('credit-problem')).toHaveTextContent(
        'Escribe la fecha límite como dd/mm/aaaa.',
        PART,
      );
      expect(button(CONFIRM)).toBeDisabled();

      await fireEvent.changeText(screen.getByLabelText(DEADLINE), '01/01/2027');
      expect(await screen.findByTestId('credit-problem')).toHaveTextContent(
        'La fecha límite no puede ser anterior a hoy.',
        PART,
      );
      expect(button(CONFIRM)).toBeDisabled();

      await fireEvent.changeText(screen.getByLabelText(DEADLINE), '15/02/2027');
      await expectPreview('$58.00', '$5.80', '$63.80');
      expect(screen.getByTestId('credit-schedule')).toHaveTextContent(
        'Un pago de $63.80 el 15/02/2027.',
      );
      expect(button(CONFIRM)).toBeEnabled();
    });

    it('lo que rebasa el límite contando el interés no se cobra, y dice cuánto le queda', async () => {
      const desk = new CreditDesk();
      // Los $58.00 caben en $60.00; con su interés de $5.80 ya no.
      desk.limit = '60.00';
      const db = shop();
      await renderShop(db, desk.routes, { permissions: CASHIER });
      await openOnCredit();

      await agreePayments('4');

      expect(await screen.findByTestId('credit-over-limit')).toHaveTextContent(
        'El crédito de $63.80 rebasa el límite del cliente: le quedan $60.00.',
        PART,
      );
      expect(button(CONFIRM)).toBeDisabled();
      await fireEvent.press(screen.getByTestId('charge-confirm'));
      expect(db.queued).toHaveLength(0);
    });

    it('lo que llega justo al límite sí se cobra', async () => {
      const desk = new CreditDesk();
      desk.limit = '63.80';
      await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openOnCredit();

      await agreePayments('4');

      await expectPreview('$58.00', '$5.80', '$63.80');
      expect(screen.queryByTestId('credit-over-limit')).toBeNull();
      expect(button(CONFIRM)).toBeEnabled();
    });

    it('lo que el cliente ya debe cuenta contra su límite', async () => {
      const desk = new CreditDesk();
      desk.limit = '100.00';
      desk.balance = '40.00';
      await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await openOnCredit();

      await agreePayments('4');

      expect(await screen.findByTestId('credit-over-limit')).toHaveTextContent(
        'El crédito de $63.80 rebasa el límite del cliente: le quedan $60.00.',
        PART,
      );
      expect(button(CONFIRM)).toBeDisabled();
    });
  });

  describe('la tasa', () => {
    it('quien no configura el crédito cobra con la tasa del cliente, fija, y la venta no lleva tasa', async () => {
      const server = new SaleServer();
      const desk = new CreditDesk();
      const db = shop();
      await renderShop(db, { ...desk.routes, [UPLOAD]: server.route }, { permissions: CASHIER });
      await openOnCredit();

      expect(await screen.findByTestId('credit-rate')).toHaveTextContent('10 %');
      expect(screen.queryByLabelText(RATE)).toBeNull();
      expect(
        screen.getByText('Es la tasa del cliente. La cambia quien configura su crédito.'),
      ).toBeOnTheScreen();

      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await confirm();
      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();

      const [sale] = await queuedOperations(db);
      expect(sale?.payload?.credit_terms).toEqual({
        term_type_id: 1,
        number_of_payments: 4,
        frequency_id: 1,
      });
    });

    it('quien lo configura puede cambiarla para esta venta, y viaja con ella', async () => {
      const desk = new CreditDesk();
      const db = shop();
      await renderShop(db, desk.routes, { permissions: MANAGER });
      await openOnCredit();
      await agreePayments('4');
      expect(await screen.findByLabelText(RATE)).toHaveDisplayValue('10');
      await expectPreview('$58.00', '$5.80', '$63.80');

      await fireEvent.changeText(screen.getByLabelText(RATE), '5');

      await expectPreview('$58.00', '$2.90', '$60.90');
      await confirm();
      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      const [sale] = await queuedOperations(db);
      expect(sale?.payload?.credit_terms).toEqual({
        term_type_id: 1,
        number_of_payments: 4,
        frequency_id: 1,
        rate: '5.00',
      });
    });

    it('sin cambiarla, quien configura manda la tasa del cliente', async () => {
      const desk = new CreditDesk();
      const db = shop();
      await renderShop(db, desk.routes, { permissions: MANAGER });
      await openOnCredit();
      await agreePayments('2');
      await expectPreview('$58.00', '$5.80', '$63.80');

      await confirm();

      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      const [sale] = await queuedOperations(db);
      expect(sale?.payload?.credit_terms).toMatchObject({ number_of_payments: 2, rate: '10.00' });
    });

    it('una tasa que la API no acepta no deja cobrar', async () => {
      const desk = new CreditDesk();
      await renderShop(shop(), desk.routes, { permissions: MANAGER });
      await openOnCredit();
      await agreePayments('4');
      await expectPreview('$58.00', '$5.80', '$63.80');

      // Entre 0 y 2 % no hay tasa válida.
      await fireEvent.changeText(screen.getByLabelText(RATE), '1');

      expect(await screen.findByTestId('credit-problem')).toHaveTextContent(
        'La tasa es 0, o va de 2 % a 30 %.',
        PART,
      );
      expect(screen.queryByTestId('credit-preview')).toBeNull();
      expect(button(CONFIRM)).toBeDisabled();

      await fireEvent.changeText(screen.getByLabelText(RATE), '0');
      await expectPreview('$58.00', '$0.00', '$58.00');
      expect(button(CONFIRM)).toBeEnabled();
    });
  });

  describe('la venta a crédito', () => {
    it('toda a crédito: espera al servidor, y con el folio queda registrada', async () => {
      const server = new SaleServer();
      const desk = new CreditDesk();
      const db = shop();
      const { api } = await renderShop(
        db,
        { ...desk.routes, [UPLOAD]: server.route },
        { permissions: CASHIER },
      );
      await openOnCredit();
      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

      await confirm();

      // Guardada, pero todavía no cobrada: el crédito lo otorga el servidor.
      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      expect(screen.queryByText(CHARGED)).toBeNull();
      expect(screen.getByTestId('charge-folio')).toHaveTextContent(
        'Una venta a crédito queda cobrada cuando el servidor la registra y le da folio.',
      );
      expect(screen.getByTestId('charge-total')).toHaveTextContent('$58.00');
      expect(screen.getByTestId('charge-on-credit')).toHaveTextContent('$58.00');
      expect(screen.getByTestId('charge-change')).toHaveTextContent('$0.00');
      // Mientras espera no se sigue a otra venta ni se cierra la ventana.
      expect(button(NEW_SALE)).toBeDisabled();
      expect(button(NEW_SALE)).toBeBusy();
      expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
      // La cuenta se consultó al elegir el crédito y otra vez justo antes de guardar.
      expect(api.requestsTo(ACCOUNT)).toHaveLength(2);
      expect(api.requestsTo(SALES)).toHaveLength(0);

      await upload(db);

      const [operation, ...others] = server.requests[0] ?? [];
      expect(others).toEqual([]);
      expect(operation).toMatchObject({
        table: 'ope_venta',
        action: 'create',
        payload: {
          customer_id: 'customer-regular',
          expected_total: '58.00',
          payments: [{ payment_method: 'method-fiado', amount: '58.00' }],
          credit_terms: { term_type_id: 1, number_of_payments: 4, frequency_id: 1 },
        },
      });
      // Subió, pero mientras no baja con folio sigue esperando.
      expect(screen.getByText(REGISTERING)).toBeOnTheScreen();

      await server.download(db);

      await waitFor(() => expect(screen.getByTestId('charge-folio')).toHaveTextContent('A-000001'));
      expect(screen.getByText(REGISTERED)).toBeOnTheScreen();
      expect(screen.queryByText(REGISTERING)).toBeNull();
      expect(button(NEW_SALE)).toBeEnabled();
      await fireEvent.press(button(NEW_SALE));
      expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
      expect(screen.queryByTestId('sales-unattended')).toBeNull();
    });

    it('con fecha límite, la venta lleva esa fecha como la espera la API', async () => {
      setToday(new Date(2027, 0, 2, 10, 30));
      const desk = new CreditDesk();
      const db = shop();
      await renderShop(db, desk.routes, { permissions: CASHIER });
      await openOnCredit();
      await agreeDeadline('15/02/2027');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

      await confirm();

      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      const [sale] = await queuedOperations(db);
      expect(sale?.payload?.credit_terms).toEqual({ term_type_id: 2, deadline: '2027-02-15' });
    });

    it('mixta: lo que no se paga con lo demás es lo que se fía, y el interés es solo de eso', async () => {
      const server = new SaleServer();
      const desk = new CreditDesk();
      const db = shop();
      await renderShop(db, { ...desk.routes, [UPLOAD]: server.route }, { permissions: CASHIER });
      await addNotebook();
      await chooseCustomer();
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await fireEvent.press(button(SPLIT));
      await typeAmount(1, RECEIVED, '20');
      await fireEvent.press(button(ADD_PAYMENT));
      await chooseMethod(2, CREDIT);

      // Lo fiado no se captura: es lo que falta, y no lleva referencia.
      const second = within(screen.getByTestId('charge-payment-2'));
      expect(screen.getByTestId('charge-credit-amount')).toHaveTextContent('$38.00');
      expect(second.queryByLabelText(AMOUNT)).toBeNull();
      expect(second.queryByLabelText(REFERENCE)).toBeNull();
      await agreePayments('3');
      await expectPreview('$38.00', '$3.80', '$41.80');

      await typeAmount(1, RECEIVED, '28');
      // Al cambiar lo recibido cambia lo que se fía, y con ello el interés.
      await waitFor(() =>
        expect(screen.getByTestId('charge-credit-amount')).toHaveTextContent('$30.00'),
      );
      await expectPreview('$30.00', '$3.00', '$33.00');
      expect(screen.getByTestId('charge-paid')).toHaveTextContent('$58.00');
      expect(screen.getByTestId('charge-change')).toHaveTextContent('$0.00');

      await confirm();

      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      expect(screen.getByTestId('charge-on-credit')).toHaveTextContent('$30.00');
      await upload(db);
      expect(server.requests[0]?.[0]?.payload).toMatchObject({
        expected_total: '58.00',
        payments: [
          { payment_method: 'method-efectivo', amount: '28.00' },
          { payment_method: 'method-fiado', amount: '30.00' },
        ],
        credit_terms: { term_type_id: 1, number_of_payments: 3, frequency_id: 1 },
      });
      await server.download(db);
      expect(await screen.findByText(REGISTERED)).toBeOnTheScreen();
    });

    it('una venta lleva un solo pago a crédito: a los demás pagos no se les ofrece', async () => {
      const desk = new CreditDesk();
      await renderShop(shop(), desk.routes, { permissions: CASHIER });
      await addNotebook();
      await chooseCustomer();
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await fireEvent.press(button(SPLIT));
      await typeAmount(1, RECEIVED, '20');
      await fireEvent.press(button(ADD_PAYMENT));
      await chooseMethod(2, CREDIT);
      await fireEvent.press(button(ADD_PAYMENT));

      const third = within(screen.getByTestId('charge-payment-3'));
      await fireEvent.press(third.getByRole('combobox', METHOD_FIELD));

      expect(await screen.findByRole('radio', { name: CARD })).toBeOnTheScreen();
      expect(screen.queryByRole('radio', { name: CREDIT })).toBeNull();
    });

    it('con crédito no se da cambio: si lo demás ya cubre el total, hay que quitar el pago a crédito', async () => {
      const desk = new CreditDesk();
      const db = shop();
      await renderShop(db, desk.routes, { permissions: CASHIER });
      await addNotebook();
      await chooseCustomer();
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await fireEvent.press(button(SPLIT));
      await fireEvent.press(button(ADD_PAYMENT));
      await chooseMethod(2, CREDIT);

      await typeAmount(1, RECEIVED, '100');

      expect(
        await screen.findByText('Los demás pagos ya cubren el total: quita el pago a crédito.'),
      ).toBeOnTheScreen();
      expect(screen.getByTestId('charge-credit-amount')).toHaveTextContent('$0.00');
      expect(button(CONFIRM)).toBeDisabled();
      await fireEvent.press(screen.getByTestId('charge-confirm'));
      expect(db.queued).toHaveLength(0);
    });

    it('un doble toque consulta, guarda y manda una sola venta a crédito', async () => {
      const desk = new CreditDesk();
      const db = shop();
      const { api } = await renderShop(db, desk.routes, { permissions: CASHIER });
      await openOnCredit();
      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      const write = jest.spyOn(db, 'writeTransaction');

      const { onClick } = button(CONFIRM).props as { onClick: (event: object) => void };
      await act(async () => {
        onClick({});
        onClick({});
      });

      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      expect(write).toHaveBeenCalledTimes(1);
      expect(api.requestsTo(ACCOUNT)).toHaveLength(2);
      expect(await db.getAll('SELECT id FROM "ope_venta"')).toHaveLength(1);
      expect(await queuedOperations(db)).toHaveLength(1);
    });

    it('el plazo se guarda en el dispositivo solo para subir: si la app se cierra, sube igual al volver', async () => {
      const server = new SaleServer();
      const desk = new CreditDesk();
      const db = shop();
      const routes = { ...desk.routes, [UPLOAD]: server.route };
      const { view } = await renderShop(db, routes, { permissions: MANAGER });
      await openOnCredit();
      await agreePayments('4');
      await fireEvent.changeText(await screen.findByLabelText(RATE), '5');
      await expectPreview('$58.00', '$2.90', '$60.90');
      await confirm();
      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();

      await view.unmount();
      db.restart();
      await renderShop(db, routes, { permissions: MANAGER });
      expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
      await upload(db);

      expect(server.requests[0]?.[0]?.payload).toMatchObject({
        payments: [{ payment_method: 'method-fiado', amount: '58.00' }],
        credit_terms: { term_type_id: 1, number_of_payments: 4, frequency_id: 1, rate: '5.00' },
      });
      expect(db.queued).toHaveLength(0);
    });
  });

  describe('justo antes de guardar', () => {
    /** Deja el cobro a crédito listo, con lo que la cuenta decía al elegirlo. */
    async function readyToCharge(desk: CreditDesk, db: TestDatabase, permissions = CASHIER) {
      const rendered = await renderShop(db, desk.routes, { permissions });
      await openOnCredit();
      await agreePayments('4');
      await expectPreview('$58.00', '$5.80', '$63.80');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      return rendered;
    }

    const expectNotCharged = async (db: TestDatabase, reason: string | RegExp) => {
      expect(await screen.findByTestId('charge-error')).toHaveTextContent(reason, PART);
      expect(screen.queryByText(REGISTERING)).toBeNull();
      expect(db.queued).toHaveLength(0);
      expect(await db.getAll('SELECT id FROM "ope_venta"')).toHaveLength(0);
      expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');
    };

    it('si el cliente ya debe más y ahora rebasa su límite, no se cobra y se ve la cuenta al día', async () => {
      const desk = new CreditDesk();
      desk.limit = '100.00';
      const db = shop();
      await readyToCharge(desk, db);
      // Otra caja le fio mientras esta ventana estaba abierta. Los $58.00 todavía
      // caben en lo que le queda; con su interés de $5.80 ya no.
      desk.balance = '40.00';

      await confirm();

      await expectNotCharged(
        db,
        'El crédito de $63.80 rebasa el límite del cliente: le quedan $60.00.',
      );
      await waitFor(() => expect(screen.getByTestId('credit-balance')).toHaveTextContent('$40.00'));
      expect(await screen.findByTestId('credit-over-limit')).toBeOnTheScreen();
      expect(button(CONFIRM)).toBeDisabled();
    });

    it('si la consulta falla, no se cobra: sin saber lo que debe no se fía', async () => {
      const desk = new CreditDesk();
      const db = shop();
      await readyToCharge(desk, db);
      desk.unreachable = true;

      await confirm();

      await expectNotCharged(db, /No se pudo consultar el crédito del cliente/);
      expect(await blocked()).toHaveTextContent(
        'No se pudo consultar el crédito del cliente.',
        PART,
      );
      expect(button(CONFIRM)).toBeDisabled();
    });

    it('si al cliente le quitaron el crédito, no se cobra', async () => {
      const desk = new CreditDesk();
      const db = shop();
      await readyToCharge(desk, db);
      desk.enabled = false;

      await confirm();

      await expectNotCharged(db, NOT_ENABLED);
      expect(await blocked()).toHaveTextContent(NOT_ENABLED, PART);
    });

    it('si la tasa del cliente cambió, quien no la decide no cobra con una cuenta distinta a la que vio', async () => {
      const desk = new CreditDesk();
      const db = shop();
      await readyToCharge(desk, db);
      desk.rate = '20.00';

      await confirm();

      await expectNotCharged(db, /El crédito del cliente cambió mientras cobrabas/);
      // Ya con la tasa nueva a la vista, cobra lo que ahora ve.
      await expectPreview('$58.00', '$11.60', '$69.60');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await confirm();
      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      expect(db.queued).toHaveLength(1);
    });

    it('si todo sigue igual, cobra con lo que el servidor acaba de contestar', async () => {
      const desk = new CreditDesk();
      const db = shop();
      const { api } = await readyToCharge(desk, db);

      await confirm();

      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      expect(screen.queryByTestId('charge-error')).toBeNull();
      expect(api.requestsTo(ACCOUNT)).toHaveLength(2);
      expect(db.queued).toHaveLength(1);
    });
  });

  describe('sin conexión', () => {
    it('sin conexión el crédito no se cobra y dice por qué; lo demás se cobra como siempre', async () => {
      const desk = new CreditDesk();
      const db = shop({ connected: false });
      const { api } = await renderShop(db, desk.routes, { permissions: CASHIER });

      await openOnCredit();

      expect(await blocked()).toHaveTextContent(NEEDS_CONNECTION, PART);
      expect(button(CONFIRM)).toBeDisabled();
      expect(api.requestsTo(ACCOUNT)).toHaveLength(0);
      await fireEvent.press(screen.getByTestId('charge-confirm'));
      expect(db.queued).toHaveLength(0);

      await fireEvent.press(screen.getByRole('checkbox', { name: CASH }));
      await confirm();
      await expectCharged('$58.00', '$58.00', '$0.00');
    });

    it('si la conexión se va con el cobro abierto, se bloquea; al volver consulta la cuenta de nuevo', async () => {
      const desk = new CreditDesk();
      const db = shop();
      const { api } = await renderShop(db, desk.routes, { permissions: CASHIER });
      await openOnCredit();
      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

      await act(() => db.emitStatus({ connected: false }));

      expect(await blocked()).toHaveTextContent(NEEDS_CONNECTION, PART);
      expect(button(CONFIRM)).toBeDisabled();
      await fireEvent.press(screen.getByTestId('charge-confirm'));
      expect(db.queued).toHaveLength(0);

      desk.balance = '100.00';
      await act(() => db.emitStatus({ connected: true }));

      // Lo que debía antes de irse la conexión ya no sirve: se pregunta otra vez.
      expect(await screen.findByTestId('credit-balance')).toHaveTextContent('$100.00');
      expect(api.requestsTo(ACCOUNT)).toHaveLength(2);
      // El plazo acordado no se perdió.
      expect(screen.getByLabelText(NUMBER_OF_PAYMENTS)).toHaveDisplayValue('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
    });

    it('si la conexión se va ya guardada la venta, deja seguir y dice que el crédito falta por otorgarse', async () => {
      const server = new SaleServer();
      const desk = new CreditDesk();
      const db = shop();
      await renderShop(db, { ...desk.routes, [UPLOAD]: server.route }, { permissions: CASHIER });
      await openOnCredit();
      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await confirm();
      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      expect(button(NEW_SALE)).toBeDisabled();

      await act(() => db.emitStatus({ connected: false }));

      expect(await screen.findByTestId('charge-credit-late')).toHaveTextContent(
        /sigue por subir\. El crédito se otorga cuando el servidor la registre/,
      );
      // Sigue sin darse por cobrada, pero la persona no se queda detenida.
      expect(screen.getByText(REGISTERING)).toBeOnTheScreen();
      expect(screen.queryByText(CHARGED)).toBeNull();
      await fireEvent.press(button(NEW_SALE));
      expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');

      await act(() => db.emitStatus({ connected: true }));
      await upload(db);
      expect(server.sales.size).toBe(1);
      await server.download(db);
      await waitFor(() => expect(screen.queryByTestId('sales-to-upload')).toBeNull());
    });

    it('si el servidor tarda, deja de esperar y deja seguir', async () => {
      const waited = jest.replaceProperty(CREDIT_RESULT_WAIT, 'timeoutMs', 60);
      try {
        const desk = new CreditDesk();
        const db = shop();
        await renderShop(db, desk.routes, { permissions: CASHIER });
        await openOnCredit();
        await agreePayments('4');
        await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
        await confirm();
        expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();

        expect(await screen.findByTestId('charge-credit-late')).toBeOnTheScreen();
        expect(button(NEW_SALE)).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Cerrar' })).toBeOnTheScreen();
      } finally {
        waited.restore();
      }
    });
  });

  describe('si el servidor no otorga el crédito', () => {
    /** Cobra el cuaderno a crédito y deja la ventana esperando al servidor. */
    async function chargeOnCredit(
      server: SaleServer,
      desk: CreditDesk,
      db: TestDatabase,
      permissions = CASHIER,
    ) {
      await renderShop(db, { ...desk.routes, [UPLOAD]: server.route }, { permissions });
      await openOnCredit();
      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await confirm();
      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
    }

    it('lo dice ahí mismo, con su motivo, y la venta queda por atender', async () => {
      const server = new SaleServer();
      server.rejection = OVER_LIMIT;
      const desk = new CreditDesk();
      const db = shop();
      await chargeOnCredit(server, desk, db);

      await upload(db);

      expect(await screen.findByTestId('charge-rejected')).toHaveTextContent(
        'El servidor no registró esta venta: El crédito de $63.80 rebasa el límite de Luis Normal: le quedan $60.00. Quedó en las ventas por atender.',
        PART,
      );
      expect(screen.getByText('Venta sin registrar')).toBeOnTheScreen();
      expect(screen.queryByText(REGISTERING)).toBeNull();
      expect(screen.queryByText(CHARGED)).toBeNull();
      expect(screen.queryByTestId('charge-credit-late')).toBeNull();
      expect(button(NEW_SALE)).toBeEnabled();
      expect(server.sales.size).toBe(0);

      await fireEvent.press(button(NEW_SALE));
      expect(screen.getByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
      await fireEvent.press(button(ATTEND));
      const list = within(await screen.findByTestId('unattended-dialog'));
      expect(list.getByText('Fiado: $58.00')).toBeOnTheScreen();
      expect(list.getByText(OVER_LIMIT.message)).toBeOnTheScreen();
    });

    it('la constancia guarda el plazo, y «Reintentar» sube la misma venta con el mismo plazo', async () => {
      const server = new SaleServer();
      server.rejection = OVER_LIMIT;
      const desk = new CreditDesk();
      const db = shop();
      await chargeOnCredit(server, desk, db, MANAGER);
      await upload(db);
      await screen.findByTestId('charge-rejected');
      await fireEvent.press(button(NEW_SALE));
      const [kept] = await db.getAll<{ carga: string }>(
        'SELECT carga FROM "local_rechazo_por_atender"',
      );
      const terms = { term_type_id: 1, number_of_payments: 4, frequency_id: 1, rate: '10.00' };
      expect(JSON.parse(kept?.carga ?? '')).toMatchObject({ credit_terms: terms });

      // El cliente abonó y ya cabe: se reintenta sin volver a capturar nada.
      await server.download(db);
      server.rejection = null;
      await fireEvent.press(button(ATTEND));
      await fireEvent.press(await findButton(RETRY));
      expect(await screen.findByText(t('sales.unattended.retried'))).toBeOnTheScreen();
      expectToastOnTop();
      await fireEvent.press(button('Cerrar'));
      await upload(db);

      const [[first], [second]] = server.requests as [SyncOperation[], SyncOperation[]];
      expect(first?.payload).toMatchObject({ credit_terms: terms });
      expect(second?.id).toBe(first?.id);
      expect(second?.key).not.toBe(first?.key);
      expect(second?.payload).toEqual(first?.payload);
      expect(server.sales.size).toBe(1);
      expect(await constancias(db)).toEqual([
        { registro: first?.id, codigo: 'limite_de_credito_excedido', estado: 'reintentado' },
      ]);
    });
  });
});

const QUICK_NOTICE = 'Venta cobrada: $58.00';
const ADD_CUSTOMER = 'Agregar cliente';
const NARROW: [string, number][] = [
  ['un teléfono', COMPACT_TEST_WIDTH],
  ['una tableta angosta', EXPANDED_TEST_WIDTH],
];
const EVERY_WIDTH: [string, number][] = [...NARROW, ['una pantalla ancha', WIDE_TEST_WIDTH]];

const renderQuick = (
  db: TestDatabase,
  routes: Record<string, FakeHandler> = {},
  session: SessionOptions = {},
) => renderShop(db, routes, session, 'quick');

/** Agrega el cuaderno y abre el cobro sin pasar por el carrito: dos toques. */
async function quickCharge(): Promise<void> {
  await fireEvent.press(await tile(NOTEBOOK));
  await waitFor(() => expect(button(OPEN)).toBeEnabled());
  await fireEvent.press(button(OPEN));
  await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
}

/** La venta se cobró y la ventana se cerró sola: queda el aviso y nada más que tocar. */
async function expectQuickDone(): Promise<void> {
  expect(await screen.findByText(QUICK_NOTICE)).toBeOnTheScreen();
  // Arriba: abajo taparía «Cobrar», que es lo que se toca en la venta siguiente.
  expectToastOnTop();
  await waitFor(() => expect(screen.queryByRole('button', { name: CONFIRM })).toBeNull());
  expect(screen.queryByRole('button', { name: NEW_SALE })).toBeNull();
  expect(screen.queryByTestId('charge-folio')).toBeNull();
}

describe('venta rápida: «Cobrar» en la barra del carrito', () => {
  it.each(NARROW)('en %s se cobra desde la barra, sin abrir el carrito', async (_name, width) => {
    await setWindowWidth(width);
    await renderQuick(shop());
    await add(NOTEBOOK);

    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    expect(screen.queryByTestId('charge-blocked')).toBeNull();
    // El carrito sigue cerrado: sus totales no están a la vista.
    expect(screen.queryByTestId('sale-total')).toBeNull();
    expect(button('Carrito (1) · $58.00')).toBeOnTheScreen();
  });

  it.each([
    ['el carrito vacío', {}, null, 'Agrega productos para cobrar.'],
    [
      'el total por confirmar',
      { priceRule: false },
      NOTEBOOK,
      'No se puede cobrar mientras el total esté por confirmar.',
    ],
    ['el total en $0.00', {}, GIFT, 'No hay nada que cobrar: el total es $0.00.'],
    [
      'un negocio sin formas de pago para cobrar',
      { methods: [[CREDIT, CREDIT_TYPE]] as [string, number][] },
      NOTEBOOK,
      'El negocio no tiene formas de pago activas para cobrar.',
    ],
  ])('con %s la barra no cobra, y dice por qué', async (_name, stock, product, reason) => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderQuick(shop(stock));
    await tile(NOTEBOOK);
    if (product) {
      await add(product);
    }

    await waitFor(() => expect(screen.getByTestId('charge-blocked')).toHaveTextContent(reason));
    expect(button(OPEN)).toBeDisabled();
    expect(screen.queryByTestId('sale-total')).toBeNull();
  });

  it('sin dispositivo ligado la barra no cobra: quien no puede enrolar ve a quién pedírselo', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    const db = shop();
    await renderQuick(db, {}, { linked: false });
    await add(NOTEBOOK);

    expect(await screen.findByText(ASK_ADMIN)).toBeOnTheScreen();
    expect(button(OPEN)).toBeDisabled();
    expect(screen.queryByRole('button', { name: SETUP })).toBeNull();
    expect(db.queued).toHaveLength(0);
  });

  it('sin dispositivo ligado, quien puede enrolar lo prepara desde la barra', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderQuick(shop(), {}, { linked: false, permissions: [...SELLER, ENROLL_DEVICES] });
    await add(NOTEBOOK);

    expect(await screen.findByTestId('charge-device')).toHaveTextContent(
      /todavía no está preparado para vender/,
    );
    expect(button(OPEN)).toBeDisabled();
    await fireEvent.press(await findButton(SETUP));

    expect(await screen.findByLabelText('Nombre del dispositivo (obligatorio)')).toBeOnTheScreen();
  });

  it('con el carrito abierto «Cobrar» está en su pie y no se ofrece dos veces', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderQuick(shop());
    await add(GIFT);
    await waitFor(() => expect(screen.getAllByTestId('charge-blocked')).toHaveLength(1));

    await fireEvent.press(await findButton('Carrito (1) · $0.00'));

    await screen.findByTestId('sale-total');
    expect(screen.getAllByRole('button', { name: OPEN })).toHaveLength(1);
    expect(screen.getAllByTestId('charge-blocked')).toHaveLength(1);

    await fireEvent.press(button('Cerrar'));

    await waitFor(() => expect(screen.queryByTestId('sale-total')).toBeNull());
    expect(screen.getAllByRole('button', { name: OPEN })).toHaveLength(1);
  });

  it('la venta rápida no le da el cobro a quien no puede vender', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderQuick(shop(), {}, { permissions: [SEE_PRODUCTS] });

    expect(await screen.findByRole('button', { name: `${NOTEBOOK}, $58.00` })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Carrito' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Agregar / })).toBeNull();
  });
});

describe('venta rápida: tres toques', () => {
  it.each(EVERY_WIDTH)(
    'en %s, producto, «Cobrar» y confirmar: la venta queda guardada y la ventana se cierra sola',
    async (_name, width) => {
      await setWindowWidth(width);
      const server = new SaleServer();
      const db = shop();
      const { api } = await renderQuick(db, { [UPLOAD]: server.route });

      await fireEvent.press(await tile(NOTEBOOK));
      await waitFor(() => expect(button(OPEN)).toBeEnabled());
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await fireEvent.press(button(CONFIRM));

      await expectQuickDone();
      // Lista para la venta siguiente: el carrito quedó vacío.
      expect((await tile(NOTEBOOK)).props.accessibilityLabel).not.toMatch(/en el carrito$/);
      await waitFor(() => expect(button(OPEN)).toBeDisabled());
      // La venta es la misma que guarda la forma completa.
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
          payments: [
            { id: expect.any(String), payment_method: 'method-efectivo', amount: '58.00' },
          ],
        },
      });
      expect(api.requestsTo(SALES)).toHaveLength(0);

      await upload(db);

      expect(server.sales.size).toBe(1);
      expect(server.requests).toHaveLength(1);
      expect(screen.queryByTestId('sales-unattended')).toBeNull();
    },
  );

  it('vendiendo de la forma completa el resultado espera a «Nueva venta», sin aviso', async () => {
    await renderShop(shop());
    await quickCharge();
    await confirm();

    await expectCharged('$58.00', '$58.00', '$0.00');
    expect(screen.queryByText(QUICK_NOTICE)).toBeNull();
    expect(button(NEW_SALE)).toBeEnabled();
  });

  it('una venta tras otra: cada una con su identificador', async () => {
    const db = shop();
    await renderQuick(db);

    await quickCharge();
    await confirm();
    await expectQuickDone();
    await quickCharge();
    await confirm();

    await waitFor(async () => expect(await queuedOperations(db)).toHaveLength(2));
    const [first, second] = await queuedOperations(db);
    expect(first?.id).not.toBe(second?.id);
    expect(await db.getAll('SELECT id FROM "ope_venta"')).toHaveLength(2);
  });

  it('un doble toque al confirmar guarda una sola venta', async () => {
    const db = shop();
    await renderQuick(db);
    await quickCharge();
    const write = jest.spyOn(db, 'writeTransaction');

    const { onClick } = button(CONFIRM).props as { onClick: (event: object) => void };
    await act(async () => {
      onClick({});
      onClick({});
    });

    await expectQuickDone();
    expect(write).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(t('sales.charge.saveFailed'))).toBeNull();
    expect(await db.getAll('SELECT id FROM "ope_venta"')).toHaveLength(1);
    expect(await db.getAll('SELECT id FROM "ope_venta_pago"')).toHaveLength(1);
    expect(await queuedOperations(db)).toHaveLength(1);
  });

  it('si el dispositivo no puede guardarla no avisa que cobró: lo dice y conserva el carrito', async () => {
    const db = shop();
    await renderQuick(db);
    await quickCharge();
    jest.spyOn(db, 'writeTransaction').mockRejectedValueOnce(new Error('disco'));

    await confirm();

    expect(await screen.findByText(t('sales.charge.saveFailed'))).toBeOnTheScreen();
    expect(screen.queryByText(QUICK_NOTICE)).toBeNull();
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');
    expect(db.queued).toHaveLength(0);

    await confirm();

    await expectQuickDone();
    expect(await queuedOperations(db)).toHaveLength(1);
  });

  it('sin conexión se cobra igual, y al reconectar sube una sola vez', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    const server = new SaleServer();
    const db = shop({ connected: false });
    const { api } = await renderQuick(db, { [UPLOAD]: server.route });

    await quickCharge();
    await confirm();

    await expectQuickDone();
    expect(await screen.findByTestId('sales-to-upload')).toHaveTextContent('Ventas por subir: 1');
    expect(api.requestsTo(UPLOAD)).toHaveLength(0);

    await act(async () => db.emitStatus({ connected: true }));
    await upload(db);
    await server.download(db);

    expect(server.sales.size).toBe(1);
    expect(server.requests).toHaveLength(1);
    await waitFor(() => expect(screen.queryByTestId('sales-to-upload')).toBeNull());
    expect(screen.queryByTestId('sales-unattended')).toBeNull();
  });
});

describe('venta rápida con lector', () => {
  const TWO_NOTEBOOKS = 'Carrito (1) · $116.00';
  const CONFIRM_TWO = 'Cobrar $116.00';
  const ADDED = 'Se agregó Cuaderno.';

  const expectCounted = (count: string) =>
    waitFor(async () =>
      expect((await tile(NOTEBOOK)).props.accessibilityLabel).toMatch(
        new RegExp(`, ${count} en el carrito$`),
      ),
    );

  /** Cobra desde la barra lo que el lector agregó: el carrito nunca se abrió. */
  async function chargeTwoFromBar(db: TestDatabase, server: SaleServer): Promise<void> {
    expect(button(TWO_NOTEBOOKS)).toBeOnTheScreen();
    expect(screen.queryByTestId('sale-total')).toBeNull();
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button(CONFIRM_TWO)).toBeEnabled());
    await fireEvent.press(button(CONFIRM_TWO));

    expect(await screen.findByText('Venta cobrada: $116.00')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByRole('button', { name: CONFIRM_TWO })).toBeNull());
    expect(screen.queryByRole('button', { name: NEW_SALE })).toBeNull();
    // Una sola venta, con las dos piezas que contó el lector.
    const [sale, ...others] = await queuedOperations(db);
    expect(others).toEqual([]);
    expect(sale?.payload).toMatchObject({
      expected_total: '116.00',
      lines: [{ variant_id: 'lined', quantity: '2.000', unit_price: '58.00' }],
      payments: [{ payment_method: 'method-efectivo', amount: '116.00' }],
    });
    await upload(db);
    expect(server.sales.size).toBe(1);
    expect(server.requests).toHaveLength(1);
    // Lista para la venta siguiente: el mosaico ya no cuenta nada.
    expect((await tile(NOTEBOOK)).props.accessibilityLabel).not.toMatch(/en el carrito$/);
    expect(button('Carrito')).toBeOnTheScreen();
  }

  it.each(NARROW)(
    'en %s, el lector de teclado suma en el mosaico y se cobra desde la barra, en dos toques',
    async (_name, width) => {
      await setWindowWidth(width);
      const server = new SaleServer();
      const db = shop();
      await renderQuick(db, { [UPLOAD]: server.route });
      await tile(NOTEBOOK);

      await readCode('CUA-R');
      expect(await screen.findByText(ADDED)).toBeOnTheScreen();
      // Arriba: abajo taparía «Cobrar», que es lo que sigue.
      expectToastOnTop();
      await expectCounted('1');
      await readCode('CUA-R');
      await expectCounted('2');

      await chargeTwoFromBar(db, server);
    },
  );

  it.each(NARROW)(
    'en %s, la cámara suma en el mosaico y, al cerrarla, se cobra desde la barra',
    async (_name, width) => {
      await setWindowWidth(width);
      const server = new SaleServer();
      const db = shop();
      await renderQuick(db, { [UPLOAD]: server.route });
      await tile(NOTEBOOK);

      await fireEvent.press(button('Escanear código'));
      const show = async () =>
        fireEvent(await screen.findByTestId('sale-camera'), 'barcodeScanned', {
          data: 'CUA-R',
          type: 'code128',
        });
      await show();
      expect(await screen.findByText(ADDED)).toBeOnTheScreen();
      // Un código a la vez: el siguiente se pide.
      await fireEvent.press(await findButton('Escanear siguiente'));
      await show();
      await waitFor(() => expect(screen.getAllByText(TWO_NOTEBOOKS).length).toBeGreaterThan(0));
      await fireEvent.press(button('Listo'));
      await waitFor(() => expect(screen.queryByTestId('sale-camera')).toBeNull());
      await expectCounted('2');

      await chargeTwoFromBar(db, server);
    },
  );
});

describe('venta rápida: cuándo el resultado se queda abierto', () => {
  it('con cambio que entregar, se queda hasta «Nueva venta» y no hay aviso', async () => {
    const db = shop();
    await renderQuick(db);
    await quickCharge();
    await fireEvent.press(button('$100.00'));

    await confirm();

    await expectCharged('$58.00', '$100.00', '$42.00');
    expect(screen.queryByText(QUICK_NOTICE)).toBeNull();
    await fireEvent.press(button(NEW_SALE));
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      payments: [{ payment_method: 'method-efectivo', amount: '100.00' }],
    });
  });

  it('con otra forma de pago por el total exacto también se cierra sola', async () => {
    const db = shop();
    await renderQuick(db);
    await quickCharge();
    await fireEvent.press(screen.getByRole('checkbox', { name: CARD }));
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

    await confirm();

    await expectQuickDone();
    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      payments: [{ payment_method: 'method-tarjeta', amount: '58.00' }],
    });
  });

  it('un pago dividido que deja cambio se queda abierto', async () => {
    await renderQuick(shop());
    await quickCharge();
    await fireEvent.press(button(SPLIT));
    await chooseMethod(1, CARD);
    await typeAmount(1, AMOUNT, '30');
    await fireEvent.press(button(ADD_PAYMENT));
    await chooseMethod(2, CASH);
    await typeAmount(2, RECEIVED, '50');
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

    await confirm();

    await expectCharged('$58.00', '$80.00', '$22.00');
    expect(screen.queryByText(QUICK_NOTICE)).toBeNull();
  });

  it('un pago dividido sin cambio se cierra solo, como cualquier venta sin nada que entregar', async () => {
    const db = shop();
    await renderQuick(db);
    await quickCharge();
    await fireEvent.press(button(SPLIT));
    await chooseMethod(1, CARD);
    await typeAmount(1, AMOUNT, '30');
    await fireEvent.press(button(ADD_PAYMENT));
    await chooseMethod(2, CASH);
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

    await confirm();

    await expectQuickDone();
    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      payments: [
        { payment_method: 'method-tarjeta', amount: '30.00' },
        { payment_method: 'method-efectivo', amount: '28.00' },
      ],
    });
  });

  it('la venta lleva al cliente elegido tras «Agregar cliente», y al cerrarse vuelve a plegarse', async () => {
    const db = shop();
    await renderQuick(db);
    await addNotebook();
    await fireEvent.press(button(ADD_CUSTOMER));
    await chooseCustomer();
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

    await confirm();

    await expectQuickDone();
    expect((await queuedOperations(db))[0]?.payload).toMatchObject({
      customer_id: 'customer-regular',
    });
    expect(await findButton(ADD_CUSTOMER)).toBeOnTheScreen();
    expect(screen.queryByRole('combobox', { name: 'Cliente' })).toBeNull();
  });

  describe('a crédito', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('espera al folio: ni aviso ni cierre hasta que el servidor la registra', async () => {
      const server = new SaleServer();
      const desk = new CreditDesk();
      const db = shop();
      await renderQuick(db, { ...desk.routes, [UPLOAD]: server.route }, { permissions: CASHIER });
      await addNotebook();
      await fireEvent.press(button(ADD_CUSTOMER));
      await chooseCustomer();
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await fireEvent.press(screen.getByRole('checkbox', { name: CREDIT }));
      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());

      await confirm();

      expect(await screen.findByText(REGISTERING)).toBeOnTheScreen();
      expect(screen.queryByText(QUICK_NOTICE)).toBeNull();
      expect(button(NEW_SALE)).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();

      await upload(db);
      await server.download(db);

      await waitFor(() => expect(screen.getByTestId('charge-folio')).toHaveTextContent('A-000001'));
      expect(screen.getByText(REGISTERED)).toBeOnTheScreen();
      expect(screen.queryByText(QUICK_NOTICE)).toBeNull();
      await fireEvent.press(button(NEW_SALE));
      expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
      expect(await findButton(ADD_CUSTOMER)).toBeOnTheScreen();
    });

    it('si el servidor no otorga el crédito, lo dice en el resultado, que sigue abierto', async () => {
      const server = new SaleServer();
      server.rejection = OVER_LIMIT;
      const desk = new CreditDesk();
      const db = shop();
      await renderQuick(db, { ...desk.routes, [UPLOAD]: server.route }, { permissions: CASHIER });
      await addNotebook();
      await fireEvent.press(button(ADD_CUSTOMER));
      await chooseCustomer();
      await fireEvent.press(button(OPEN));
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await fireEvent.press(screen.getByRole('checkbox', { name: CREDIT }));
      await agreePayments('4');
      await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
      await confirm();
      await screen.findByText(REGISTERING);

      await upload(db);

      expect(await screen.findByTestId('charge-rejected')).toBeOnTheScreen();
      expect(screen.queryByText(QUICK_NOTICE)).toBeNull();
      await fireEvent.press(button(NEW_SALE));
      expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
    });
  });
});

describe('venta rápida: si el servidor rechaza la venta ya cerrada', () => {
  it.each(EVERY_WIDTH)(
    'en %s queda en «Ventas por atender», con su motivo',
    async (_name, width) => {
      await setWindowWidth(width);
      const server = new SaleServer();
      server.rejection = TOTAL_MISMATCH;
      const db = shop();
      await renderQuick(db, { [UPLOAD]: server.route });
      await quickCharge();
      await confirm();
      await expectQuickDone();

      await upload(db);

      expect(await screen.findByTestId('sales-unattended')).toHaveTextContent(ONE_UNATTENDED);
      expect(screen.queryByTestId('sales-to-upload')).toBeNull();
      expect(server.sales.size).toBe(0);
      await fireEvent.press(button(ATTEND));
      const list = within(await screen.findByTestId('unattended-dialog'));
      expect(list.getByText('$58.00')).toBeOnTheScreen();
      expect(
        list.getByText(/El servidor calcula \$60\.00 y aquí se cobraron \$58\.00/),
      ).toBeOnTheScreen();
      expect(await constancias(db)).toHaveLength(1);
    },
  );
});
