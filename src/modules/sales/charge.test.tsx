/**
 * El cobro de la 6.5, con la pantalla real de Productos, la base del
 * dispositivo y una API simulada: cuándo se puede cobrar, qué se envía a
 * `POST /sales/` y qué pasa cuando la respuesta falla o no llega.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import type { SessionGrant } from '@/core/api';
import { LOCAL_RESOURCES, ResourceListRoute } from '@/core/navigation';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler, FakeRequest, FakeResponse } from '@/core/testing';
import { createGrant, createSignedInStore, renderWithApp } from '@/core/testing';
import { SaleProvider } from '@/modules/sales';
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
const SELLER = [SELL, SEE_CUSTOMERS, SEE_PRODUCTS];

const NOTEBOOK = 'Cuaderno';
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

const SALES = 'POST /sales/';
const REFRESH = 'POST /auth/refresh/';
const ENROLL = 'POST /devices/';
const ATTACH = 'POST /auth/device/';

const OPEN = 'Cobrar';
const CONFIRM = 'Cobrar $58.00';
const RETRY = 'Reintentar';
const PENDING = 'Terminar el cobro pendiente';
const NEW_SALE = 'Nueva venta';
const SPLIT = 'Dividir el pago';
const ADD_PAYMENT = 'Agregar otro pago';
const RECEIVED = 'Recibido (obligatorio)';
const AMOUNT = 'Importe (obligatorio)';
const REFERENCE = 'Referencia';
const METHOD_FIELD = { name: 'Forma de pago (obligatorio)' };
const SETUP = 'Preparar este dispositivo';
const ASK_ADMIN = 'Pide al administrador que prepare este dispositivo para vender.';
const UNCONFIRMED = /no se sabe si la venta se registró/;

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

/** Lo que ya bajó al dispositivo: un cuaderno de $58.00, una muestra gratis y las formas de pago. */
function shop({
  methods = ALL_METHODS,
  connected = true,
  priceRule = true,
  owner = '',
}: Shop = {}) {
  const db = new TestDatabase(LOCAL_TABLES, owner);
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
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={() => db.opened()}
      resources={LOCAL_RESOURCES}
    >
      <SaleProvider>
        <ResourceListRoute />
      </SaleProvider>
    </SyncProvider>,
    store,
  );
  return { api, store };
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

/** La venta como la devuelve la API: con su folio y sus propias cifras. */
function registered(overrides: Record<string, string> = {}): FakeHandler {
  return ({ body }) => ({
    status: 201,
    body: {
      id: (body as { id: string }).id,
      folio: 'A-000001',
      total: '58.00',
      paid_total: '58.00',
      change: '0.00',
      lines: [],
      payments: [],
      ...overrides,
    },
  });
}

const NO_NETWORK: FakeHandler = () => {
  throw new TypeError('Network request failed');
};

const rejected = (status: number, code: string, message: string): FakeHandler => {
  return () => ({ status, body: { code, message } });
};

/** Una ruta que no contesta hasta soltarla, como una red lenta. */
function held(handler: FakeHandler) {
  let release: () => void = () => undefined;
  const route: FakeHandler = (request: FakeRequest) =>
    new Promise<FakeResponse>((resolve) => {
      release = () => resolve(handler(request));
    });
  return { route, release: () => act(async () => release()) };
}

async function expectResult(folio: string, total: string, paid: string, change: string) {
  expect(await screen.findByText('Venta registrada')).toBeOnTheScreen();
  expect(screen.getByTestId('charge-folio')).toHaveTextContent(folio);
  expect(screen.getByTestId('charge-total')).toHaveTextContent(total);
  expect(screen.getByTestId('charge-paid')).toHaveTextContent(paid);
  expect(screen.getByTestId('charge-change')).toHaveTextContent(change);
}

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

  it('sin conexión no se cobra, y al volver sí', async () => {
    const db = shop({ connected: false });
    const { api } = await renderShop(db, { [SALES]: registered() });
    await add(NOTEBOOK);

    await expectBlocked('Sin conexión todavía no se puede cobrar. El carrito se conserva.');
    await fireEvent.press(button(OPEN));
    expect(screen.queryByTestId('charge-confirm')).toBeNull();

    await act(() => db.emitStatus({ connected: true }));

    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    expect(screen.queryByTestId('charge-blocked')).toBeNull();
    expect(api.requestsTo(SALES)).toHaveLength(0);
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
});

describe('pago único', () => {
  it('el efectivo exacto queda listo al abrir: un toque registra la venta', async () => {
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await openCharge();

    expect(screen.getByLabelText(RECEIVED)).toHaveDisplayValue('58.00');
    expect(screen.getByTestId('charge-change')).toHaveTextContent('$0.00');
    await confirm();

    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    const [sale] = api.requestsTo(SALES);
    expect(sale?.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      lines: [{ variant_id: 'lined', quantity: '1.000' }],
      payments: [{ payment_method: 'method-efectivo', amount: '58.00' }],
    });
    // El identificador de la venta es también su llave de idempotencia.
    expect(sale?.headers['Idempotency-Key']).toBe((sale?.body as { id: string }).id);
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
    const { api } = await renderShop(shop(), {
      [SALES]: registered({ paid_total: '100.00', change: '42.00' }),
    });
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

    await expectResult('A-000001', '$58.00', '$100.00', '$42.00');
    expect(api.requestsTo(SALES)[0]?.body).toMatchObject({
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
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await openCharge();

    await fireEvent.changeText(screen.getByLabelText(RECEIVED), '57.99');

    expect(screen.getByTestId('charge-missing')).toHaveTextContent('$0.01');
    expect(button(CONFIRM)).toBeDisabled();
    await confirm();
    expect(api.requestsTo(SALES)).toHaveLength(0);
  });

  it('tocar otra forma de pago cubre el total con ella, con su referencia', async () => {
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await openCharge();

    await fireEvent.press(screen.getByRole('checkbox', { name: CARD }));

    expect(screen.queryByLabelText(RECEIVED)).toBeNull();
    expect(screen.queryByTestId('charge-quick')).toBeNull();
    expect(screen.getByLabelText(REFERENCE)).toHaveProp('maxLength', 80);
    await fireEvent.changeText(screen.getByLabelText(REFERENCE), ' AUT 4471 ');
    await confirm();

    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    expect(api.requestsTo(SALES)[0]?.body).toMatchObject({
      payments: [{ payment_method: 'method-tarjeta', amount: '58.00', reference: 'AUT 4471' }],
    });
  });

  it('la venta lleva al cliente elegido, y «Nueva venta» vacía carrito y cliente', async () => {
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await addNotebook();
    await fireEvent.press(screen.getByRole('combobox', { name: 'Cliente' }));
    await fireEvent.press(await screen.findByRole('radio', { name: REGULAR }));
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
    await confirm();
    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');

    await fireEvent.press(button(NEW_SALE));

    expect(api.requestsTo(SALES)[0]?.body).toMatchObject({ customer_id: 'customer-regular' });
    expect(screen.queryByText('Venta registrada')).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.getByRole('combobox', { name: 'Cliente' })).not.toHaveAccessibilityValue({
      text: REGULAR,
    });
    expect(button(OPEN)).toBeDisabled();
  });

  it('cerrar la ventana sin cobrar conserva el carrito', async () => {
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await openCharge();

    await fireEvent.press(button('Cerrar'));

    expect(screen.queryByTestId('charge-confirm')).toBeNull();
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');
    expect(api.requestsTo(SALES)).toHaveLength(0);
  });
});

describe('dividir el pago', () => {
  async function openSplit(): Promise<void> {
    await openCharge();
    await fireEvent.press(button(SPLIT));
  }

  it('reparte el total entre varias formas de pago y da cambio del efectivo', async () => {
    const { api } = await renderShop(shop(), {
      [SALES]: registered({ paid_total: '80.00', change: '22.00' }),
    });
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

    await expectResult('A-000001', '$58.00', '$80.00', '$22.00');
    expect(api.requestsTo(SALES)[0]?.body).toMatchObject({
      payments: [
        { payment_method: 'method-tarjeta', amount: '30.00' },
        { payment_method: 'method-efectivo', amount: '50.00' },
      ],
    });
  });

  it('lo que no es efectivo no puede pasar del total', async () => {
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await openSplit();
    await chooseMethod(1, CARD);

    await typeAmount(1, AMOUNT, '58.01');

    expect(screen.getByText(/Solo se da cambio de lo recibido en efectivo/)).toBeOnTheScreen();
    expect(button(CONFIRM)).toBeDisabled();
    await confirm();
    expect(api.requestsTo(SALES)).toHaveLength(0);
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

describe('el envío de la venta', () => {
  it('un doble toque no registra dos ventas', async () => {
    const slow = held(registered());
    const { api } = await renderShop(shop(), { [SALES]: slow.route });
    await openCharge();

    // Los toques llegan juntos, antes de que el botón alcance a verse ocupado.
    const { onClick } = button(CONFIRM).props as { onClick: (event: object) => void };
    await act(async () => {
      onClick({});
      onClick({});
    });
    await confirm();

    expect(api.requestsTo(SALES)).toHaveLength(1);
    await slow.release();
    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    expect(api.requestsTo(SALES)).toHaveLength(1);
  });

  it('mientras se envía la ventana no se puede cerrar', async () => {
    const slow = held(registered());
    await renderShop(shop(), { [SALES]: slow.route });
    await openCharge();

    await confirm();

    expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
    await slow.release();
  });

  it('si la red falla conserva el cobro y reintenta con la misma carga y la misma llave', async () => {
    let online = false;
    const { api } = await renderShop(shop(), {
      [SALES]: (request) => (online ? registered()(request) : NO_NETWORK(request)),
    });
    await openCharge();
    await fireEvent.press(button('$100.00'));

    await confirm();

    expect(await screen.findByText(UNCONFIRMED)).toBeOnTheScreen();
    // Ya no se puede cambiar nada del cobro: solo reintentar.
    expect(screen.queryByLabelText(RECEIVED)).toBeNull();
    expect(screen.queryByTestId('charge-confirm')).toBeNull();
    expect(screen.getByTestId('charge-total')).toHaveTextContent('$58.00');

    await fireEvent.press(button(RETRY));
    expect(await screen.findByText(UNCONFIRMED)).toBeOnTheScreen();
    online = true;
    await fireEvent.press(button(RETRY));

    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    const attempts = api.requestsTo(SALES);
    expect(attempts).toHaveLength(3);
    const [first] = attempts;
    for (const attempt of attempts) {
      expect(JSON.stringify(attempt.body)).toBe(JSON.stringify(first?.body));
      expect(attempt.headers['Idempotency-Key']).toBe(first?.headers['Idempotency-Key']);
    }
    expect(first?.body).toMatchObject({ payments: [{ amount: '100.00' }] });
  });

  it('un error del servidor tampoco dice si la venta quedó: se reintenta igual', async () => {
    let healthy = false;
    const { api } = await renderShop(shop(), {
      [SALES]: (request) =>
        healthy
          ? registered()(request)
          : { status: 500, body: { code: 'error', message: 'Error interno.' } },
    });
    await openCharge();

    await confirm();
    expect(await screen.findByText(UNCONFIRMED)).toBeOnTheScreen();
    healthy = true;
    await fireEvent.press(button(RETRY));

    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    const [first, second] = api.requestsTo(SALES);
    expect(second?.body).toEqual(first?.body);
    expect(second?.headers['Idempotency-Key']).toBe(first?.headers['Idempotency-Key']);
  });

  it('un cobro sin respuesta sigue pendiente aunque se cierre la ventana o cambie el carrito', async () => {
    let online = false;
    const { api } = await renderShop(shop(), {
      [SALES]: (request) => (online ? registered()(request) : NO_NETWORK(request)),
    });
    await openCharge();
    await confirm();
    expect(await screen.findByText(UNCONFIRMED)).toBeOnTheScreen();

    await fireEvent.press(button('Cerrar'));
    // El carrito sigue ahí y se puede tocar, pero lo que se reenvía no cambia.
    await add(NOTEBOOK);
    await waitFor(() => expect(screen.getByTestId('sale-total')).toHaveTextContent('$116.00'));
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
    online = true;
    await fireEvent.press(button(PENDING));
    expect(await screen.findByText(UNCONFIRMED)).toBeOnTheScreen();
    await fireEvent.press(button(RETRY));

    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    const [first, second] = api.requestsTo(SALES);
    expect(second?.body).toEqual(first?.body);
    expect(second?.body).toMatchObject({ lines: [{ variant_id: 'lined', quantity: '1.000' }] });
    expect(second?.headers['Idempotency-Key']).toBe(first?.headers['Idempotency-Key']);
  });

  it('si la API rechaza la venta dice por qué y deja corregir, con el carrito intacto', async () => {
    let fixed = false;
    const { api } = await renderShop(shop(), {
      [SALES]: (request) =>
        fixed
          ? registered()(request)
          : rejected(422, 'pago_insuficiente', 'El pago no cubre el total de la venta.')(request),
    });
    await openCharge();

    await confirm();

    expect(await screen.findByText('El pago no cubre el total de la venta.')).toBeOnTheScreen();
    expect(screen.queryByText(UNCONFIRMED)).toBeNull();
    expect(screen.getByLabelText(RECEIVED)).toHaveDisplayValue('58.00');
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');

    fixed = true;
    await confirm();
    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    expect(api.requestsTo(SALES)).toHaveLength(2);
  });

  it('si la API dice que falta el dispositivo, lo muestra y no deja un cobro pendiente', async () => {
    await renderShop(shop(), {
      [SALES]: rejected(422, 'dispositivo_requerido', 'La venta necesita un dispositivo enrolado.'),
    });
    await openCharge();

    await confirm();

    expect(await screen.findByText('La venta necesita un dispositivo enrolado.')).toBeOnTheScreen();
    await fireEvent.press(button('Cerrar'));
    expect(button(OPEN)).toBeEnabled();
    expect(screen.queryByRole('button', { name: PENDING })).toBeNull();
  });

  it('si la API registra otro total, muestra sus cifras y avisa de la diferencia', async () => {
    await renderShop(shop(), {
      [SALES]: registered({ total: '60.00', paid_total: '100.00', change: '40.00' }),
    });
    await openCharge();
    await fireEvent.press(button('$100.00'));
    expect(screen.getByTestId('charge-change')).toHaveTextContent('$42.00');

    await confirm();

    await expectResult('A-000001', '$60.00', '$100.00', '$40.00');
    expect(
      screen.getByText(/La venta se registró por \$60\.00, no por los \$58\.00 que se mostraban/),
    ).toBeOnTheScreen();
  });

  it('si el total coincide no avisa de ninguna diferencia', async () => {
    await renderShop(shop(), { [SALES]: registered() });
    await openCharge();

    await confirm();

    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    expect(screen.queryByText(/La venta se registró por/)).toBeNull();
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

  it('cada cobro nuevo lleva otro identificador', async () => {
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await openCharge();
    await confirm();
    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    await fireEvent.press(button(NEW_SALE));

    await openCharge();
    await confirm();
    await waitFor(() => expect(api.requestsTo(SALES)).toHaveLength(2));

    const [first, second] = api.requestsTo(SALES).map((request) => request.body as { id: string });
    expect(second?.id).not.toBe(first?.id);
  });
});

describe('al cambiar de sesión o de negocio', () => {
  /** Dos negocios, cada uno con su base y su dispositivo. */
  async function renderTwoBusinesses(routes: Record<string, FakeHandler>) {
    const next = grant({}, 2);
    next.summary.business = { ...next.summary.business, id: 'business-2' };
    next.summary.session_id = 'session-2';
    const byFile: Record<string, TestDatabase> = {
      'prueba_business-1_user-1.db': shop({ owner: ' Uno' }),
      'prueba_business-2_user-1.db': shop({ owner: ' Dos' }),
    };
    const { store, api } = await createSignedInStore(SELLER, {
      ...ROUTES,
      [REFRESH]: () => ({ body: grant() }),
      'POST /auth/switch/': () => ({ body: next }),
      ...routes,
    });
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={(_schema, filename) => (byFile[filename] as TestDatabase).opened()}
        resources={LOCAL_RESOURCES}
      >
        <SaleProvider>
          <ResourceListRoute />
        </SaleProvider>
      </SyncProvider>,
      store,
    );
    return { store, api };
  }

  async function openChargeOf(product: string): Promise<void> {
    await add(product);
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
  }

  it('la ventana de cobro abierta no pasa al otro negocio', async () => {
    const { store, api } = await renderTwoBusinesses({ [SALES]: registered() });
    await openChargeOf(`${NOTEBOOK} Uno`);

    await act(() => store.switchBusiness('business-2'));

    expect(await tile(`${NOTEBOOK} Dos`)).toBeOnTheScreen();
    expect(screen.queryByTestId('charge-confirm')).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(api.requestsTo(SALES)).toHaveLength(0);
  });

  it('un cobro sin respuesta de un negocio no queda pendiente en el otro', async () => {
    const { store } = await renderTwoBusinesses({ [SALES]: NO_NETWORK });
    await openChargeOf(`${NOTEBOOK} Uno`);
    await confirm();
    expect(await screen.findByText(UNCONFIRMED)).toBeOnTheScreen();

    await act(() => store.switchBusiness('business-2'));

    expect(await tile(`${NOTEBOOK} Dos`)).toBeOnTheScreen();
    expect(screen.queryByText(UNCONFIRMED)).toBeNull();
    expect(screen.queryByRole('button', { name: PENDING })).toBeNull();
    expect(button(OPEN)).toBeDisabled();
  });

  it('el cobro abierto y el pendiente son de una persona en un negocio, aunque la pantalla siga montada', async () => {
    // Sin la base del dispositivo nada desmonta la pantalla al cambiar de sesión.
    function Probe() {
      const { charging, setCharging, pendingCharge, setPendingCharge } = useCurrentSale();
      const start = () => {
        setCharging(true);
        setPendingCharge({
          request: { id: 'venta-1', lines: [], payments: [] },
          expectedTotal: '58.00',
        });
      };
      return (
        <>
          <Button label="Empezar" onPress={start} />
          <Text testID="probe">{`${charging}/${pendingCharge?.request.id ?? 'nada'}`}</Text>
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
    expect(screen.getByTestId('probe')).toHaveTextContent('true/venta-1');

    await act(() => store.switchBusiness('business-2'));

    expect(screen.getByTestId('probe')).toHaveTextContent('false/nada');
  });

  it('la respuesta de una venta que llega después del cambio no toca el carrito nuevo', async () => {
    const slow = held(registered());
    const { store } = await renderTwoBusinesses({ [SALES]: slow.route });
    await openChargeOf(`${NOTEBOOK} Uno`);
    await confirm();

    await act(() => store.switchBusiness('business-2'));
    await add(`${NOTEBOOK} Dos`);
    await waitFor(() => expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00'));
    await slow.release();

    expect(screen.queryByText('Venta registrada')).toBeNull();
    expect(screen.getByTestId('sale-total')).toHaveTextContent('$58.00');
    expect(button(OPEN)).toBeEnabled();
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
    const { api } = await renderShop(shop(), { [SALES]: registered() });
    await add(NOTEBOOK);
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();

    await fireEvent.press(await findButton('Carrito (1) · $58.00'));
    await waitFor(() => expect(button(OPEN)).toBeEnabled());
    await fireEvent.press(button(OPEN));

    // Una ventana no queda sobre otra: el carrito se cerró.
    await waitFor(() => expect(button(CONFIRM)).toBeEnabled());
    expect(screen.queryByTestId('sale-total')).toBeNull();
    await confirm();
    await expectResult('A-000001', '$58.00', '$58.00', '$0.00');
    await fireEvent.press(button(NEW_SALE));

    expect(api.requestsTo(SALES)).toHaveLength(1);
    expect(await findButton('Carrito')).toBeOnTheScreen();
  });

  it('en angosto el motivo del bloqueo también se ve en el pie del carrito', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderShop(shop({ connected: false }));
    await add(NOTEBOOK);

    await fireEvent.press(await findButton('Carrito (1) · $58.00'));

    await waitFor(() =>
      expect(screen.getByTestId('charge-blocked')).toHaveTextContent(/Sin conexión/),
    );
    expect(button(OPEN)).toBeDisabled();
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
