/**
 * Productos como espacio de venta, con la configuración real de los módulos y
 * la base del dispositivo: el catálogo de mosaicos agrega al carrito, que suma
 * como la API y no se pierde al ir a otra pantalla.
 * Los importes esperados salen de ejecutar `modules/sales/totals.py` de
 * companion-api con las mismas partidas.
 */
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { useCameraPermissions } from 'expo-camera';
import { useEffect, useState } from 'react';

import type { CatalogRow } from '@/core/api';
import {
  buildMenu,
  LOCAL_RESOURCES,
  ResourceListRoute,
  SALE_PATH,
  SaleRoute,
} from '@/core/navigation';
import type { SaleMode } from '@/core/settings';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import {
  createGrant,
  createMemorySaleModeStorage,
  createSignedInStore,
  renderWithApp,
} from '@/core/testing';
import { modules } from '@/modules';
import { SaleProvider } from '@/modules/sales';
import { resourceKeys } from '@/resources';
import { Button } from '@/ui';
import { expectToastOnTop } from '@/ui/testing/toast';
import {
  COMPACT_TEST_WIDTH,
  EXPANDED_TEST_WIDTH,
  setWindowWidth,
  WIDE_TEST_WIDTH,
} from '@/ui/testing/window';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/catalog/products',
  useLocalSearchParams: () => ({ module: 'catalog', resource: 'products' }),
  Slot: () => null,
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));

// El lector de teclado solo existe en web. Aquí se carga esa mitad, con un
// `document` simulado al que las pruebas le entregan teclas fabricadas.
jest.mock('@/ui/scanner/useKeyboardScanner', () =>
  jest.requireActual('@/ui/scanner/useKeyboardScanner.web'),
);

const SELL = 'ventas.venta.crear';
const SEE_CUSTOMERS = 'clientes.cliente.ver';
const SEE_PRODUCTS = 'catalogo.producto.ver';
const SELLER = [SELL, SEE_CUSTOMERS, SEE_PRODUCTS];

const PIECE = 1;
const KILOGRAM = 2;
const UNITS: CatalogRow[] = [
  { id: PIECE, key: 'pieza', name: 'Pieza', abbreviation: 'pza', allows_decimals: false },
  { id: KILOGRAM, key: 'kilogramo', name: 'Kilogramo', abbreviation: 'kg', allows_decimals: true },
];

const NOTEBOOK = 'Cuaderno';
const LINED = 'Cuaderno Raya';
const SQUARED = 'Cuaderno Cuadro';
const SUGAR = 'Azúcar';
const PENCIL = 'Lápiz';
const SEARCH = 'Buscar producto por nombre, marca o SKU';
const EMPTY_CART = 'El carrito está vacío';
const UNCONFIRMED = 'Por confirmar';
const CUSTOMER_FIELD = { name: 'Cliente' };
const VIP = 'Rosa Vip';
const NEW_CUSTOMER = 'Ana Nueva';
const REGULAR = 'Luis Normal';

const CUSTOMERS = 'GET /customers/';
const VIP_ROW = 'GET /customers/customer-vip/';
const REGULAR_ROW = 'GET /customers/customer-regular/';

const LOCAL_TABLES = LOCAL_RESOURCES.map(([, local]) => local);

const ROUTES: Record<string, FakeHandler> = {
  'POST /sync/token/': () => ({
    body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
  }),
  'GET /catalogs/': () => ({ body: { units: UNITS } }),
  [CUSTOMERS]: () => ({
    body: {
      count: 3,
      next: null,
      results: [
        { id: 'customer-vip', name: VIP },
        { id: 'customer-regular', name: REGULAR },
        { id: 'customer-new', name: NEW_CUSTOMER },
      ],
    },
  }),
  [VIP_ROW]: () => ({
    body: { id: 'customer-vip', name: VIP, is_vip: true, discount_rate: '12.50' },
  }),
  [REGULAR_ROW]: () => ({
    body: { id: 'customer-regular', name: REGULAR, is_vip: false, discount_rate: '0.00' },
  }),
};

interface Device {
  /** Si los precios del negocio ya incluyen impuesto; `null`: el dato todavía no baja. */
  pricesIncludeTax?: 'si' | 'no' | null;
  connected?: boolean;
  /** Para distinguir de quién es el catálogo. */
  owner?: string;
}

/**
 * El catálogo que ya bajó: un cuaderno con dos presentaciones y IVA, azúcar a
 * granel sin impuestos y un lápiz con IVA e IEPS.
 */
function device({ pricesIncludeTax = 'si', connected = true, owner = '' }: Device = {}) {
  const db = new TestDatabase(LOCAL_TABLES, owner);
  const active = { id_estatus_fk: 1, version: 1 };
  const product = (id: string, nombre: string, unidad: number) =>
    db.seed('ope_producto', { id, nombre, id_unidad_medida_fk: unidad, ...active });
  const variant = (
    id: string,
    producto: string,
    nombre: string | null,
    sku: string,
    precio: string,
  ) => db.seed('ope_variante', { id, id_producto_fk: producto, nombre, sku, precio, ...active });
  const tax = (id: string, tasa: string) => db.seed('ope_impuesto', { id, tasa, ...active });
  const taxed = (producto: string, impuesto: string) =>
    db.seed('ope_producto_impuesto', {
      id: `${producto}-${impuesto}`,
      id_producto_fk: producto,
      id_impuesto_fk: impuesto,
      ...active,
    });

  product('notebook', `Cuaderno${owner}`, PIECE);
  variant('lined', 'notebook', 'Raya', 'CUA-R', '58.00');
  variant('squared', 'notebook', 'Cuadro', 'CUA-C', '60.00');
  product('sugar', `${SUGAR}${owner}`, KILOGRAM);
  variant('sugar-bulk', 'sugar', null, 'AZU-1', '187.90');
  product('pencil', `${PENCIL}${owner}`, PIECE);
  variant('pencil-2', 'pencil', null, 'LAP-2', '9.99');
  tax('vat', '16.0000');
  tax('ieps', '8.0000');
  taxed('notebook', 'vat');
  taxed('pencil', 'vat');
  taxed('pencil', 'ieps');
  // El descuento del cliente baja con él: la venta lo lee del dispositivo.
  db.seed('ope_cliente', {
    id: 'customer-vip',
    nombre: VIP,
    es_vip: 1,
    porcentaje_descuento: '12.50',
    ...active,
  });
  db.seed('ope_cliente', {
    id: 'customer-regular',
    nombre: REGULAR,
    es_vip: 0,
    porcentaje_descuento: '0.00',
    ...active,
  });
  // Dado de alta sin conexión: todavía no baja con lo que el servidor sabe de él.
  db.seed('ope_cliente', { id: 'customer-new', nombre: NEW_CUSTOMER, id_estatus_fk: 1 });
  if (pricesIncludeTax !== null) {
    db.seed('sis_propiedad', {
      id: 'price-rule',
      clave: 'precios_incluyen_impuesto',
      valor_predeterminado: 'si',
      ...active,
    });
  }
  if (pricesIncludeTax === 'no') {
    // El negocio cambió el valor de fábrica.
    db.seed('sis_propiedad_negocio', {
      id: 'price-rule-business',
      id_propiedad_fk: 'price-rule',
      valor: 'no',
      ...active,
    });
  }
  db.emitStatus({ connected });
  return db;
}

let client: QueryClient | null = null;

/** Deja avisar que la base local cambió, como hace la app cuando baja algo. */
function CacheProbe() {
  const current = useQueryClient();
  useEffect(() => {
    client = current;
  }, [current]);
  return null;
}

async function localChanged(): Promise<void> {
  await act(() => client?.invalidateQueries({ queryKey: resourceKeys.root }));
}

async function renderSale(
  db: TestDatabase,
  permissions: string[] = SELLER,
  routes: Record<string, FakeHandler> = {},
  /** La forma de vender que el equipo recuerda; sin ella, la de fábrica. */
  saleMode: SaleMode | null = null,
) {
  const { store, api } = await createSignedInStore(permissions, { ...ROUTES, ...routes });
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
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
  return { api, store };
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

const button = (name: string) => screen.getByRole('button', { name });

/** El mosaico de un producto para quien vende: dice qué pasa al tocarlo y cuánto cuesta. */
const tile = (product: string) =>
  screen.findByRole('button', {
    name: new RegExp(`^(Agregar|Elegir la presentación de) ${product}(, |$)`),
  });

const PRESENTATION = / (Raya|Cuadro)$/;

/** Toca el mosaico del producto y, si tiene varias presentaciones, elige la pedida. */
async function add(name: string): Promise<void> {
  await fireEvent.press(await tile(name.replace(PRESENTATION, '')));
  if (PRESENTATION.test(name)) {
    await fireEvent.press(await screen.findByRole('button', { name: `Agregar ${name}` }));
  }
}

async function search(text: string): Promise<void> {
  await fireEvent.changeText(screen.getByLabelText(SEARCH), text);
}

async function chooseCustomer(name: string): Promise<void> {
  await fireEvent.press(screen.getByRole('combobox', CUSTOMER_FIELD));
  await fireEvent.press(await screen.findByRole('radio', { name }));
}

async function setQuantity(name: string, typed: string): Promise<void> {
  await fireEvent.press(button(`Cambiar la cantidad de ${name}`));
  await fireEvent.changeText(await screen.findByLabelText('Cantidad'), typed);
}

interface Totals {
  subtotal: string;
  discount?: string;
  tax: string;
  total: string;
}

async function expectTotals({ subtotal, discount = '$0.00', tax, total }: Totals): Promise<void> {
  await waitFor(() => expect(screen.getByTestId('sale-total')).toHaveTextContent(total));
  expect(screen.getByTestId('sale-subtotal')).toHaveTextContent(subtotal);
  expect(screen.getByTestId('sale-discount')).toHaveTextContent(discount);
  expect(screen.getByTestId('sale-tax')).toHaveTextContent(tax);
}

/** Ningún importe de la venta se muestra: ni el total ni sus partes. */
async function expectUnconfirmed(): Promise<void> {
  await waitFor(() => expect(screen.getByTestId('sale-total')).toHaveTextContent(UNCONFIRMED));
  for (const part of ['subtotal', 'discount', 'tax']) {
    expect(screen.getByTestId(`sale-${part}`)).toHaveTextContent(UNCONFIRMED);
  }
}

type KeyListener = (event: KeyboardEvent) => void;

const browserGlobals = globalThis as { document?: Document };
const originalDocument = browserGlobals.document;
let keyListeners: KeyListener[] = [];
let keyClock = 0;

/** El mínimo de navegador que usa el lector de teclado: dónde escucha las teclas. */
function installKeyboard(): void {
  keyListeners = [];
  keyClock = 1000;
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

const NO_FIELD = { tagName: 'BODY' };
const TEXT_FIELD = { tagName: 'INPUT' };
/** Pausa entre teclas de un lector y de una persona, en milisegundos. */
const READER_PACE = 8;
const PERSON_PACE = 250;

function pressKey(key: string, target: object, pace: number) {
  keyClock += pace;
  const event = {
    key,
    timeStamp: keyClock,
    target,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    preventDefault: jest.fn(),
    stopPropagation: jest.fn(),
  };
  for (const listener of keyListeners) {
    listener(event as unknown as KeyboardEvent);
  }
  return event;
}

/** Teclea el código y Enter, como un lector conectado como teclado. Devuelve su Enter. */
async function typeCode(code: string, { target = NO_FIELD, pace = READER_PACE } = {}) {
  let enter: ReturnType<typeof pressKey> | undefined;
  await act(async () => {
    for (const key of code) {
      pressKey(key, target, pace);
    }
    enter = pressKey('Enter', target, pace);
  });
  await settle();
  return enter;
}

const SCAN = 'Escanear código';
const CAMERA = 'sale-camera';
const CAMERA_GRANTED = { granted: true, status: 'granted', canAskAgain: true, expires: 'never' };

function setCameraPermission(permission: object) {
  const request = jest.fn(() => Promise.resolve(permission));
  jest
    .mocked(useCameraPermissions)
    .mockImplementation(() => [permission, request, jest.fn()] as never);
  return request;
}

async function openCamera(): Promise<void> {
  await fireEvent.press(await screen.findByRole('button', { name: SCAN }));
}

const realNow = Date.now.bind(Date);
/** Lo que se adelanta el reloj: el tiempo que la cámara pasa sin entregar cuadros. */
let clockAhead = 0;
const TEN_MINUTES_MS = 10 * 60_000;
const SCAN_NEXT = 'Escanear siguiente';

/** La única forma de leer otro código: pedirlo. */
async function scanNext(): Promise<void> {
  await fireEvent.press(screen.getByRole('button', { name: SCAN_NEXT }));
}

/** Varios cuadros en el mismo instante, antes de que la pantalla alcance a cambiar. */
async function showTogether(...codes: string[]): Promise<void> {
  const deliver = screen.getByTestId(CAMERA).props.onBarcodeScanned as
    ((event: { data: string }) => void) | undefined;
  await act(async () => {
    codes.forEach((data) => deliver?.({ data }));
  });
  await settle();
}

/** Un cuadro de la cámara simulada con ese código a la vista. */
async function showToCamera(code: string): Promise<void> {
  await fireEvent(screen.getByTestId(CAMERA), 'barcodeScanned', { data: code, type: 'code128' });
  await settle();
}

beforeEach(async () => {
  jest.clearAllMocks();
  client = null;
  clockAhead = 0;
  installKeyboard();
  setCameraPermission(CAMERA_GRANTED);
  await setWindowWidth(WIDE_TEST_WIDTH);
});

afterEach(() => {
  browserGlobals.document = originalDocument;
});

describe('permisos de la venta', () => {
  const menu = (permissions: string[]) =>
    buildMenu(modules, (permission) => permissions.includes(permission));

  it('no hay una entrada «Venta» aparte: se vende desde Productos', () => {
    const entries = menu(SELLER);

    expect(entries.filter(({ href }) => href === SALE_PATH)).toMatchObject([
      { label: 'Productos' },
    ]);
    expect(entries.find(({ label }) => label === 'Venta')).toBeUndefined();
    expect(SALE_PATH).toBe('/catalog/products');
  });

  it('Productos aparece para quien vende o consulta el catálogo, y para nadie más', () => {
    const entry = (permissions: string[]) =>
      menu(permissions).find(({ href }) => href === SALE_PATH);

    expect(entry([SELL])).toBeDefined();
    expect(entry([SEE_PRODUCTS])).toBeDefined();
    expect(entry(['ventas.metodo_pago.ver', SEE_CUSTOMERS])).toBeUndefined();
  });

  it('quien solo consulta el catálogo lo ve sin controles de venta', async () => {
    await renderSale(device(), [SEE_PRODUCTS, SEE_CUSTOMERS]);

    // El mosaico abre el detalle, como siempre.
    await fireEvent.press(await screen.findByRole('button', { name: `${SUGAR}, $187.90` }));

    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/sugar');
    expect(screen.queryByText('Carrito')).toBeNull();
    expect(screen.queryByText(EMPTY_CART)).toBeNull();
    expect(screen.queryByTestId('sale-total')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Agregar / })).toBeNull();
    expect(screen.queryByRole('button', { name: `Ver ${SUGAR}` })).toBeNull();
  });

  it('sin permiso de vender ni de ver el catálogo no se muestra ni se lee nada', async () => {
    await renderSale(device(), [SEE_CUSTOMERS]);

    expect(await screen.findByText('No disponible')).toBeOnTheScreen();
    await settle();
    expect(screen.queryByText(SUGAR)).toBeNull();
    expect(screen.queryByLabelText(SEARCH)).toBeNull();
  });

  it('quien vende sin permiso sobre el catálogo lo lee del dispositivo y no puede administrarlo', async () => {
    const { api } = await renderSale(device(), [SELL]);

    await add(SUGAR);

    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
    expect(api.requestsTo('GET /products/')).toHaveLength(0);
    // Unir las pantallas no le da el detalle ni las altas.
    expect(screen.queryByRole('button', { name: `Ver ${SUGAR}` })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nuevo producto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Importar' })).toBeNull();
  });

  it('sin permiso de ver clientes no se ofrece elegir uno ni se piden', async () => {
    const { api } = await renderSale(device(), [SELL]);

    await add(LINED);
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
    expect(screen.queryByRole('combobox', CUSTOMER_FIELD)).toBeNull();
    expect(api.requestsTo(CUSTOMERS)).toHaveLength(0);
  });

  it('la dirección anterior de la venta lleva a Productos solo a quien puede vender', async () => {
    const seller = await createSignedInStore(SELLER, ROUTES);
    await renderWithApp(<SaleRoute />, seller.store);
    expect(mockRedirect).toHaveBeenCalledWith('/catalog/products');

    mockRedirect.mockClear();
    screen.unmount();
    const viewer = await createSignedInStore([SEE_PRODUCTS], ROUTES);
    await renderWithApp(<SaleRoute />, viewer.store);
    expect(await screen.findByText('No disponible')).toBeOnTheScreen();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe('administrar el catálogo sin perder la venta', () => {
  it('ver un producto tiene su propio botón y no lo agrega', async () => {
    await renderSale(device());
    await add(SUGAR);
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });

    await fireEvent.press(button(`Ver ${NOTEBOOK}`));

    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/notebook');
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
    expect(screen.queryByRole('button', { name: `Agregar ${LINED}` })).toBeNull();
  });

  it('crear e importar se ofrecen aparte, solo con su permiso', async () => {
    await renderSale(device(), [...SELLER, 'catalogo.producto.crear']);
    await tile(SUGAR);

    await fireEvent.press(button('Nuevo producto'));
    await fireEvent.press(button('Importar'));

    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/new');
    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/import');
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it('salir de Productos y volver conserva el carrito, el cliente y la búsqueda', async () => {
    /** Como el marco de la app: la venta vive arriba y la pantalla de abajo cambia. */
    function Frame() {
      const [elsewhere, setElsewhere] = useState(false);
      return (
        <SaleProvider>
          <Button label="Cambiar de pantalla" onPress={() => setElsewhere((now) => !now)} />
          {elsewhere ? null : <ResourceListRoute />}
        </SaleProvider>
      );
    }
    const db = device();
    const { store } = await createSignedInStore(SELLER, ROUTES);
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={() => db.opened()}
        resources={LOCAL_RESOURCES}
      >
        <Frame />
      </SyncProvider>,
      store,
    );
    await add(LINED);
    await chooseCustomer(VIP);
    await search('AZU');
    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });

    await fireEvent.press(button('Cambiar de pantalla'));
    expect(screen.queryByTestId('sale-total')).toBeNull();
    await fireEvent.press(button('Cambiar de pantalla'));

    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });
    expect(screen.getByLabelText(SEARCH)).toHaveDisplayValue('AZU');
    expect(screen.getByRole('combobox', CUSTOMER_FIELD)).toHaveAccessibilityValue({ text: VIP });
    expect(button(`Retirar ${LINED} del carrito`)).toBeOnTheScreen();
    await tile(SUGAR);
    expect(screen.queryByRole('button', { name: `Ver ${NOTEBOOK}` })).toBeNull();
  });
});

describe('búsqueda y presentaciones', () => {
  it('un producto con una sola presentación se agrega con un toque', async () => {
    await renderSale(device());

    await fireEvent.press(await screen.findByRole('button', { name: `Agregar ${SUGAR}, $187.90` }));

    expect(
      await screen.findByRole('button', { name: `Retirar ${SUGAR} del carrito` }),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Presentación')).toBeNull();
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
  });

  it('con varias presentaciones pide elegir una, con su nombre, su SKU y su precio', async () => {
    await renderSale(device());

    await fireEvent.press(
      await screen.findByRole('button', {
        name: `Elegir la presentación de ${NOTEBOOK}, $58.00 a $60.00`,
      }),
    );

    expect(await screen.findByText(LINED)).toBeOnTheScreen();
    expect(screen.getByText(SQUARED)).toBeOnTheScreen();
    expect(screen.getByText('CUA-R')).toBeOnTheScreen();
    expect(screen.getByText('CUA-C')).toBeOnTheScreen();
    expect(screen.getByText('$58.00')).toBeOnTheScreen();
    expect(screen.getByText('$60.00')).toBeOnTheScreen();
    // Nada entra al carrito hasta elegir.
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));

    expect(screen.queryByText(LINED)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it('un producto sin presentaciones activas lo dice y no agrega nada', async () => {
    const db = device();
    await db.execute("UPDATE ope_variante SET id_estatus_fk = 2 WHERE id = 'sugar-bulk'");
    await renderSale(db);

    await add(SUGAR);

    expect(
      await screen.findByText(`${SUGAR} no tiene presentaciones a la venta.`),
    ).toBeOnTheScreen();
    // Arriba: abajo taparía la barra del carrito.
    expectToastOnTop();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it.each([
    ['por nombre', 'cuader', NOTEBOOK, SUGAR],
    ['por SKU', 'AZU-1', SUGAR, NOTEBOOK],
    ['por parte del código', 'LAP', PENCIL, SUGAR],
  ])('encuentra %s', async (_case, text, found, hidden) => {
    await renderSale(device());
    await tile(NOTEBOOK);

    await search(text);

    await waitFor(() => expect(screen.queryByText(hidden)).toBeNull());
    expect(screen.getByText(found)).toBeOnTheScreen();
  });

  it('dice cuando nada coincide', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);

    await search('engrapadora');

    expect(await screen.findByText('Nada coincide con «engrapadora».')).toBeOnTheScreen();
  });

  it('funciona sin conexión y no pide el catálogo a la API', async () => {
    const { api } = await renderSale(device({ connected: false }));

    await add(SQUARED);

    await expectTotals({ subtotal: '$51.72', tax: '$8.28', total: '$60.00' });
    expect(api.requestsTo('GET /products/')).toHaveLength(0);
    expect(api.requestsTo('GET /variants/')).toHaveLength(0);
  });

  it('agrega la presentación elegida y no otra del mismo producto', async () => {
    await renderSale(device());

    await add(SQUARED);

    expect(
      await screen.findByRole('button', { name: `Retirar ${SQUARED} del carrito` }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: `Retirar ${LINED} del carrito` })).toBeNull();
    await expectTotals({ subtotal: '$51.72', tax: '$8.28', total: '$60.00' });
  });

  it('las dos presentaciones de un producto son partidas distintas', async () => {
    await renderSale(device());

    await add(LINED);
    await add(SQUARED);

    expect(
      await screen.findByRole('button', { name: `Retirar ${SQUARED} del carrito` }),
    ).toBeOnTheScreen();
    expect(button(`Retirar ${LINED} del carrito`)).toBeOnTheScreen();
    await expectTotals({ subtotal: '$101.72', tax: '$16.28', total: '$118.00' });
  });
});

describe('cantidades', () => {
  it('agregar otra vez lo mismo suma una pieza a su partida', async () => {
    await renderSale(device());

    await add(LINED);
    await add(LINED);

    expect(await screen.findByText('2 pza')).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: `Retirar ${LINED} del carrito` })).toHaveLength(1);
    await expectTotals({ subtotal: '$100.00', tax: '$16.00', total: '$116.00' });
  });

  it('los botones de la partida suman y quitan una pieza', async () => {
    await renderSale(device());
    await add(LINED);
    await screen.findByText('1 pza');

    await fireEvent.press(button(`Agregar una pieza de ${LINED}`));
    await fireEvent.press(button(`Agregar una pieza de ${LINED}`));
    await expectTotals({ subtotal: '$150.00', tax: '$24.00', total: '$174.00' });

    await fireEvent.press(button(`Quitar una pieza de ${LINED}`));
    await expectTotals({ subtotal: '$100.00', tax: '$16.00', total: '$116.00' });
  });

  it('la última pieza no se quita restando', async () => {
    await renderSale(device());
    await add(LINED);
    await screen.findByText('1 pza');

    expect(button(`Quitar una pieza de ${LINED}`)).toBeDisabled();
  });

  it('una cantidad escrita cambia el importe de la partida', async () => {
    await renderSale(device());
    await add(LINED);
    await screen.findByText('1 pza');

    await setQuantity(LINED, '3');
    await fireEvent.press(button('Guardar'));

    expect(await screen.findByText('3 pza')).toBeOnTheScreen();
    await expectTotals({ subtotal: '$150.00', tax: '$24.00', total: '$174.00' });
  });

  it('lo que se vende por pieza no acepta decimales', async () => {
    await renderSale(device());
    await add(LINED);
    await screen.findByText('1 pza');

    await setQuantity(LINED, '2.5');

    expect(screen.getByText('Se vende por pieza: sin decimales.')).toBeOnTheScreen();
    // El campo no deja escribir el punto ni lo que sigue.
    expect(screen.getByLabelText('Cantidad')).toHaveDisplayValue('2');
  });

  it('lo que se vende a granel acepta hasta tres decimales, como la API', async () => {
    await renderSale(device());
    await add(SUGAR);
    await screen.findByText('1 kg');

    await setQuantity(SUGAR, '0.3359');
    expect(screen.getByLabelText('Cantidad')).toHaveDisplayValue('0.335');
    await fireEvent.press(button('Guardar'));

    expect(await screen.findByText('0.335 kg')).toBeOnTheScreen();
    await expectTotals({ subtotal: '$62.95', tax: '$0.00', total: '$62.95' });
  });

  it.each([
    ['vacía', ''],
    ['en cero', '0'],
  ])('una cantidad %s no se guarda', async (_case, typed) => {
    await renderSale(device());
    await add(LINED);
    await screen.findByText('1 pza');

    await setQuantity(LINED, typed);

    expect(button('Guardar')).toBeDisabled();
    await fireEvent.press(button('Cancelar'));
    expect(await screen.findByText('1 pza')).toBeOnTheScreen();
  });

  it('sin el catálogo de unidades solo se venden piezas enteras', async () => {
    await renderSale(device(), SELLER, { 'GET /catalogs/': () => ({ body: {} }) });
    await add(SUGAR);
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });

    await setQuantity(SUGAR, '0.5');

    expect(screen.getByLabelText('Cantidad')).toHaveDisplayValue('0');
    expect(button('Guardar')).toBeDisabled();
  });

  it('retirar una partida la saca del carrito y del total', async () => {
    await renderSale(device());
    await add(LINED);
    await add(SUGAR);
    await expectTotals({ subtotal: '$237.90', tax: '$8.00', total: '$245.90' });

    await fireEvent.press(button(`Retirar ${SUGAR} del carrito`));

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
    expect(screen.queryByRole('button', { name: `Retirar ${SUGAR} del carrito` })).toBeNull();
  });

  it('el carrito vacío lo dice y suma cero', async () => {
    await renderSale(device());

    expect(await screen.findByText(EMPTY_CART)).toBeOnTheScreen();
    await expectTotals({ subtotal: '$0.00', tax: '$0.00', total: '$0.00' });
  });
});

/** Dos cuadernos de raya, 0.335 kg de azúcar y un lápiz. */
async function fillCart(): Promise<void> {
  await add(LINED);
  await add(LINED);
  await add(SUGAR);
  await add(PENCIL);
  await screen.findByText('2 pza');
  await setQuantity(SUGAR, '0.335');
  await fireEvent.press(button('Guardar'));
  await screen.findByText('0.335 kg');
}

describe('totales como los calcula la API', () => {
  it('con precios que ya incluyen impuesto, lo extrae de cada partida', async () => {
    await renderSale(device({ pricesIncludeTax: 'si' }));

    await fillCart();

    await expectTotals({ subtotal: '$171.01', tax: '$17.93', total: '$188.94' });
  });

  it('con precios sin impuesto en el negocio, lo suma encima', async () => {
    await renderSale(device({ pricesIncludeTax: 'no' }));

    await fillCart();

    await expectTotals({ subtotal: '$188.94', tax: '$20.96', total: '$209.90' });
  });

  it('un impuesto inactivo, que ya no está en el dispositivo, no se cobra', async () => {
    const db = device({ pricesIncludeTax: 'no' });
    await db.execute("DELETE FROM ope_impuesto WHERE id = 'ieps'");
    await renderSale(db);

    await add(PENCIL);

    await expectTotals({ subtotal: '$9.99', tax: '$1.60', total: '$11.59' });
  });

  it('el precio es el que el dispositivo tiene ahora, no el de cuando se agregó', async () => {
    const db = device();
    await renderSale(db);
    await add(LINED);
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });

    await db.execute("UPDATE ope_variante SET precio = '64.50' WHERE id = 'lined'");
    await localChanged();

    await expectTotals({ subtotal: '$55.60', tax: '$8.90', total: '$64.50' });
  });
});

describe('cliente opcional', () => {
  it('sin cliente la venta no lleva descuento', async () => {
    const { api } = await renderSale(device());

    await add(LINED);

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
    expect(screen.getByRole('combobox', CUSTOMER_FIELD)).toBeOnTheScreen();
    expect(api.requestsTo(VIP_ROW)).toHaveLength(0);
  });

  it('el descuento de un cliente VIP se aplica a cada partida', async () => {
    await renderSale(device());
    await fillCart();

    await chooseCustomer(VIP);

    await expectTotals({
      subtotal: '$173.25',
      discount: '$23.62',
      tax: '$15.69',
      total: '$165.32',
    });
  });

  it('un cliente que no es VIP no cambia el total', async () => {
    await renderSale(device());
    await add(LINED);

    await chooseCustomer(REGULAR);

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });

  it('al quitar el cliente se va su descuento', async () => {
    await renderSale(device());
    await add(LINED);
    await chooseCustomer(VIP);
    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });

    await fireEvent.press(screen.getByRole('combobox', CUSTOMER_FIELD));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Sin selección' }));

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });
});

describe('nunca un total a medias', () => {
  it('sin saber si los precios incluyen impuesto, no muestra importes de la venta', async () => {
    await renderSale(device({ pricesIncludeTax: null }));

    await add(LINED);

    expect(
      await screen.findByText(/si los precios del negocio ya incluyen impuestos/),
    ).toBeOnTheScreen();
    await expectUnconfirmed();
  });

  it('sin conexión el descuento del cliente VIP sale del dispositivo y el total se confirma', async () => {
    const { api } = await renderSale(device({ connected: false }));
    await add(LINED);
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });

    await chooseCustomer(VIP);

    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });
    expect(screen.queryByText(/se consulta con conexión/)).toBeNull();
    expect(api.requestsTo(VIP_ROW)).toHaveLength(0);
  });

  it('al perder la conexión con un cliente elegido, el total sigue confirmado con su descuento', async () => {
    const db = device();
    await renderSale(db);
    await add(LINED);
    await chooseCustomer(VIP);
    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });

    await act(() => db.emitStatus({ connected: false }));

    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });
  });

  it('el descuento no se le pide a la API ni con conexión: aunque falle, el total sale del dispositivo', async () => {
    const { api } = await renderSale(device(), SELLER, {
      [VIP_ROW]: () => ({ status: 500, body: { detail: 'falló' } }),
    });
    await add(LINED);

    await chooseCustomer(VIP);

    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });
    expect(api.requestsTo(VIP_ROW)).toHaveLength(0);
  });

  it('un cliente dado de alta sin conexión, que todavía no baja con su descuento, cuenta sin descuento', async () => {
    await renderSale(device({ connected: false }));
    await add(LINED);

    await chooseCustomer(NEW_CUSTOMER);

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });

  it('si el descuento del cliente cambia en el dispositivo, el total se recalcula con el nuevo', async () => {
    const db = device();
    await renderSale(db);
    await add(LINED);
    await chooseCustomer(VIP);
    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });

    // Dejó de ser VIP en el servidor y eso ya bajó: su porcentaje ya no cuenta.
    await db.execute("UPDATE ope_cliente SET es_vip = 0 WHERE id = 'customer-vip'");
    await localChanged();

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });

  it('un producto que dejó de estar activo se marca y no entra al total', async () => {
    const db = device();
    await renderSale(db);
    await add(LINED);
    await add(SUGAR);
    await expectTotals({ subtotal: '$237.90', tax: '$8.00', total: '$245.90' });

    await db.execute("UPDATE ope_producto SET id_estatus_fk = 2 WHERE id = 'sugar'");
    await localChanged();

    expect(await screen.findByText(`${SUGAR} (no disponible)`)).toBeOnTheScreen();
    expect(screen.getByText(/ya no está disponible/)).toBeOnTheScreen();
    await expectUnconfirmed();

    await fireEvent.press(button(`Retirar ${SUGAR} del carrito`));

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });

  it('una presentación que dejó de estar activa también', async () => {
    const db = device();
    await renderSale(db);
    await add(LINED);
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });

    await db.execute("UPDATE ope_variante SET id_estatus_fk = 2 WHERE id = 'lined'");
    await localChanged();

    expect(await screen.findByText(`${LINED} (no disponible)`)).toBeOnTheScreen();
    await expectUnconfirmed();
  });

  it('mientras se leen los impuestos de una partida no muestra un total', async () => {
    const db = device();
    await renderSale(db);
    await tile(NOTEBOOK);
    await settle();
    const release = db.holdReads();

    await add(LINED);

    await expectUnconfirmed();
    await act(async () => release());
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });
});

describe('carritos que no se mezclan', () => {
  /** Dos sesiones, cada una con su base: la segunda es otro negocio u otra persona. */
  async function renderTwoSessions(change: 'business' | 'user', saleMode: SaleMode | null = null) {
    const first = device({ owner: ' Uno' });
    const second = device({ owner: ' Dos', pricesIncludeTax: 'no' });
    const next = createGrant(SELLER, 2);
    if (change === 'business') {
      next.summary.business = { ...next.summary.business, id: 'business-2' };
    } else {
      next.summary.user = { ...next.summary.user, id: 'user-2', name: 'Beto Ruiz' };
    }
    const byFile: Record<string, TestDatabase> = {
      'prueba_business-1_user-1.db': first,
      [`prueba_${next.summary.business.id}_${next.summary.user.id}.db`]: second,
    };
    const { store } = await createSignedInStore(SELLER, {
      ...ROUTES,
      'POST /auth/switch/': () => ({ body: next }),
    });
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={(_schema, filename) => byFile[filename].opened()}
        resources={LOCAL_RESOURCES}
      >
        <SaleProvider>
          <ResourceListRoute />
        </SaleProvider>
      </SyncProvider>,
      store,
      undefined,
      createMemorySaleModeStorage(saleMode),
    );
    return { first, store };
  }

  it('al cambiar de negocio el carrito empieza vacío, con el catálogo y las reglas del nuevo', async () => {
    const { store } = await renderTwoSessions('business');
    await add('Cuaderno Uno Raya');
    await chooseCustomer(VIP);
    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });

    await act(() => store.switchBusiness('business-2'));

    expect(await tile('Cuaderno Dos')).toBeOnTheScreen();
    expect(screen.queryByText(/Uno/)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    await expectTotals({ subtotal: '$0.00', tax: '$0.00', total: '$0.00' });
    expect(screen.getByRole('combobox', CUSTOMER_FIELD)).not.toHaveAccessibilityValue({
      text: VIP,
    });

    // La misma presentación, con la regla de precios del segundo negocio.
    await add('Cuaderno Dos Raya');
    await expectTotals({ subtotal: '$58.00', tax: '$9.28', total: '$67.28' });
  });

  it('una lectura del negocio anterior que llega tarde no aparece en el siguiente', async () => {
    const { first, store } = await renderTwoSessions('business');
    await tile('Cuaderno Uno');
    await settle();
    const release = first.holdReads();
    await add('Cuaderno Uno Raya');

    await act(() => store.switchBusiness('business-2'));
    expect(await tile('Cuaderno Dos')).toBeOnTheScreen();
    await act(async () => release());
    await settle();

    expect(screen.queryByText(/Uno/)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    await expectTotals({ subtotal: '$0.00', tax: '$0.00', total: '$0.00' });
  });

  it('el carrito tampoco pasa al negocio siguiente si la pantalla sigue montada', async () => {
    // Sin la base del dispositivo nada desmonta la pantalla al cambiar de sesión.
    const next = createGrant(SELLER, 2);
    next.summary.business = { ...next.summary.business, id: 'business-2' };
    const notebook = {
      id: 'notebook',
      name: 'Cuaderno',
      variants: [{ id: 'lined', price: '58.00' }],
    };
    const { store } = await createSignedInStore(SELLER, {
      ...ROUTES,
      'POST /auth/switch/': () => ({ body: next }),
      'GET /products/': () => ({ body: { count: 1, next: null, results: [notebook] } }),
    });
    await renderWithApp(
      <SaleProvider>
        <ResourceListRoute />
      </SaleProvider>,
      store,
    );
    await add('Cuaderno');
    expect(
      await screen.findByRole('button', { name: 'Retirar Cuaderno del carrito' }),
    ).toBeOnTheScreen();

    await act(() => store.switchBusiness('business-2'));

    expect(await screen.findByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Retirar Cuaderno del carrito' })).toBeNull();
  });

  it('una lectura que se resuelve tarde no agrega nada al negocio siguiente', async () => {
    const { first, store } = await renderTwoSessions('business');
    await tile('Cuaderno Uno');
    await settle();
    const release = first.holdReads();
    await typeCode('AZU-1');

    await act(() => store.switchBusiness('business-2'));
    expect(await tile('Cuaderno Dos')).toBeOnTheScreen();
    await act(async () => release());
    await settle();

    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.queryByText(/Se agregó/)).toBeNull();
    expect(screen.queryByText(/Uno/)).toBeNull();
    await expectTotals({ subtotal: '$0.00', tax: '$0.00', total: '$0.00' });
  });

  it('el mismo código se busca en el catálogo del negocio en que se está', async () => {
    const { store } = await renderTwoSessions('business');
    await tile('Cuaderno Uno');
    await typeCode('CUA-R');
    expect(
      await screen.findByRole('button', { name: 'Retirar Cuaderno Uno Raya del carrito' }),
    ).toBeOnTheScreen();

    await act(() => store.switchBusiness('business-2'));
    await tile('Cuaderno Dos');
    await typeCode('CUA-R');

    expect(
      await screen.findByRole('button', { name: 'Retirar Cuaderno Dos Raya del carrito' }),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Uno/)).toBeNull();
    // Una sola pieza, con la regla de precios del segundo negocio.
    await expectTotals({ subtotal: '$58.00', tax: '$9.28', total: '$67.28' });
  });

  it('la cámara de otra persona lee en su catálogo y en su carrito', async () => {
    const { store } = await renderTwoSessions('user');
    await openCamera();
    await showToCamera('AZU-1');
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });

    await act(() => store.switchBusiness('business-1'));
    await tile('Cuaderno Dos');

    // La cámara no sigue abierta para quien llega, y su carrito empieza vacío.
    expect(screen.queryByTestId(CAMERA)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    await openCamera();
    await showToCamera('CUA-C');
    expect(
      await screen.findByRole('button', { name: 'Retirar Cuaderno Dos Cuadro del carrito' }),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Uno/)).toBeNull();
  });

  it('otra persona en el mismo negocio empieza con el carrito vacío', async () => {
    const { store } = await renderTwoSessions('user');
    await add('Cuaderno Uno Raya');
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });

    await act(() => store.switchBusiness('business-1'));

    expect(await tile('Cuaderno Dos')).toBeOnTheScreen();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.queryByText(/Uno/)).toBeNull();
    await expectTotals({ subtotal: '$0.00', tax: '$0.00', total: '$0.00' });
  });

  it('la venta rápida es del equipo: la persona siguiente la encuentra puesta, sin lo que llevaba la anterior', async () => {
    const { store } = await renderTwoSessions('user', 'quick');
    await add('Cuaderno Uno Raya');
    await fireEvent.press(button('Agregar cliente'));
    await waitFor(async () =>
      expect((await tile('Cuaderno Uno')).props.accessibilityLabel).toMatch(/, 1 en el carrito$/),
    );

    await act(() => store.switchBusiness('business-1'));

    const next = await tile('Cuaderno Dos');
    expect(next.props.accessibilityLabel).not.toMatch(/en el carrito$/);
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    // Sigue vendiendo rápido: el cliente vuelve a esperar plegado.
    expect(screen.getByRole('button', { name: 'Agregar cliente' })).toBeOnTheScreen();
    expect(screen.queryByRole('combobox', CUSTOMER_FIELD)).toBeNull();
  });
});

describe('en el teléfono', () => {
  beforeEach(() => setWindowWidth(COMPACT_TEST_WIDTH));

  const cartBar = (name: string) => screen.findByRole('button', { name });

  it('el catálogo se ve con un resumen del carrito siempre a la vista', async () => {
    await renderSale(device());

    await tile(NOTEBOOK);
    expect(screen.queryByText(EMPTY_CART)).toBeNull();
    expect(await cartBar('Carrito')).toBeOnTheScreen();

    await add(LINED);
    await add(SQUARED);

    await fireEvent.press(await cartBar('Carrito (2) · $118.00'));

    expect(
      await screen.findByRole('button', { name: `Retirar ${SQUARED} del carrito` }),
    ).toBeOnTheScreen();
    await expectTotals({ subtotal: '$101.72', tax: '$16.28', total: '$118.00' });
  });

  it('abrir el carrito y volver conserva la búsqueda y el cliente', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);
    await search('AZU');
    await add(SUGAR);

    await fireEvent.press(await cartBar('Carrito (1) · $187.90'));
    await chooseCustomer(REGULAR);
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));

    expect(screen.queryByTestId('sale-total')).toBeNull();
    expect(screen.getByLabelText(SEARCH)).toHaveDisplayValue('AZU');
    await waitFor(() => expect(screen.queryByText(NOTEBOOK)).toBeNull());
    expect(await tile(SUGAR)).toBeOnTheScreen();

    await fireEvent.press(await cartBar('Carrito (1) · $187.90'));
    await waitFor(() =>
      expect(screen.getByRole('combobox', CUSTOMER_FIELD)).toHaveAccessibilityValue({
        text: REGULAR,
      }),
    );
  });

  it('el resumen no muestra un total que no se puede confirmar', async () => {
    await renderSale(device({ pricesIncludeTax: null }));

    await add(LINED);

    expect(await cartBar(`Carrito (1) · ${UNCONFIRMED}`)).toBeOnTheScreen();
  });
});

describe('según el ancho', () => {
  it('con lugar, el carrito va al costado del catálogo', async () => {
    await renderSale(device());

    await tile(NOTEBOOK);

    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.getByTestId('sale-total')).toBeOnTheScreen();
    expect(screen.getByLabelText(SEARCH)).toBeOnTheScreen();
  });

  it('en una tableta angosta el carrito no le quita lugar al catálogo: va en su barra', async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
    await renderSale(device());

    await tile(NOTEBOOK);

    expect(screen.queryByTestId('sale-total')).toBeNull();
    expect(screen.getByRole('button', { name: 'Carrito' })).toBeOnTheScreen();
  });
});

/** Otro producto con el mismo código que el lápiz: no debería pasar, pero no se elige por nadie. */
async function seedSameCode(db: TestDatabase): Promise<void> {
  const active = { id_estatus_fk: 1, version: 1 };
  db.seed('ope_producto', {
    id: 'eraser',
    nombre: 'Borrador',
    id_unidad_medida_fk: PIECE,
    ...active,
  });
  db.seed('ope_variante', {
    id: 'eraser-1',
    id_producto_fk: 'eraser',
    nombre: null,
    sku: 'LAP-2',
    precio: '5.00',
    ...active,
  });
}

const NOT_FOUND = (code: string) =>
  `Ningún producto activo tiene el código «${code}». No se agregó nada.`;

describe('identificar un código leído', () => {
  it('el código exacto de una presentación agrega esa y no otra del mismo producto', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);

    await typeCode('CUA-C');

    expect(
      await screen.findByRole('button', { name: `Retirar ${SQUARED} del carrito` }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: `Retirar ${LINED} del carrito` })).toBeNull();
    expect(screen.getByText(`Se agregó ${SQUARED}.`)).toBeOnTheScreen();
    // Arriba: abajo taparía la barra del carrito, donde sigue la venta.
    expectToastOnTop();
    await expectTotals({ subtotal: '$51.72', tax: '$8.28', total: '$60.00' });
  });

  it.each([
    ['un código que no existe', '7501000000000'],
    ['solo el principio de un código', 'CUA'],
    ['un código con un carácter de más', 'CUA-C1'],
    ['el mismo código con otras mayúsculas', 'cua-c'],
    ['parte del nombre de un producto', 'Cuaderno'],
  ])('%s no agrega nada: no se agrega por semejanza', async (_case, code) => {
    await renderSale(device());
    await tile(NOTEBOOK);

    await typeCode(code);

    expect(await screen.findByText(NOT_FOUND(code))).toBeOnTheScreen();
    expectToastOnTop();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    await expectTotals({ subtotal: '$0.00', tax: '$0.00', total: '$0.00' });
  });

  it('una presentación inactiva no se agrega aunque su código coincida', async () => {
    const db = device();
    await db.execute("UPDATE ope_variante SET id_estatus_fk = 2 WHERE id = 'squared'");
    await renderSale(db);
    await tile(NOTEBOOK);

    await typeCode('CUA-C');

    expect(await screen.findByText(NOT_FOUND('CUA-C'))).toBeOnTheScreen();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it('la presentación de un producto inactivo tampoco', async () => {
    const db = device();
    await db.execute("UPDATE ope_producto SET id_estatus_fk = 2 WHERE id = 'sugar'");
    await renderSale(db);
    await tile(NOTEBOOK);

    await typeCode('AZU-1');

    expect(await screen.findByText(NOT_FOUND('AZU-1'))).toBeOnTheScreen();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it('si el código es de más de una presentación, pregunta cuál y no elige', async () => {
    const db = device();
    await seedSameCode(db);
    await renderSale(db);
    await tile(NOTEBOOK);

    await typeCode('LAP-2');

    const eraser = await screen.findByRole('button', { name: 'Agregar Borrador' });
    expect(screen.getByRole('button', { name: `Agregar ${PENCIL}` })).toBeOnTheScreen();
    // Nada entra al carrito hasta que la persona elige.
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();

    await fireEvent.press(eraser);

    expect(
      await screen.findByRole('button', { name: 'Retirar Borrador del carrito' }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: `Retirar ${PENCIL} del carrito` })).toBeNull();
  });

  it('cerrar esa pregunta sin elegir no agrega nada', async () => {
    const db = device();
    await seedSameCode(db);
    await renderSale(db);
    await tile(NOTEBOOK);
    await typeCode('LAP-2');
    await screen.findByRole('button', { name: 'Agregar Borrador' });

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));

    expect(screen.queryByRole('button', { name: 'Agregar Borrador' })).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it('sin el catálogo en el dispositivo lo dice y no agrega', async () => {
    const { store } = await createSignedInStore(SELLER, {
      ...ROUTES,
      'GET /products/': () => ({ body: { count: 0, next: null, results: [] } }),
    });
    await renderWithApp(
      <SaleProvider>
        <ResourceListRoute />
      </SaleProvider>,
      store,
    );
    await screen.findByText(EMPTY_CART);

    await typeCode('AZU-1');

    expect(
      await screen.findByText(/El catálogo todavía no está en el dispositivo/),
    ).toBeOnTheScreen();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it('lee sin conexión y sin pedir nada a la API', async () => {
    const { api } = await renderSale(device({ connected: false }));
    await tile(NOTEBOOK);

    await typeCode('AZU-1');

    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
    expect(api.requestsTo('GET /products/')).toHaveLength(0);
    expect(api.requestsTo('GET /variants/')).toHaveLength(0);
  });
});

describe('lector conectado como teclado', () => {
  it('leer otra vez el mismo código suma una pieza a su partida', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);

    await typeCode('CUA-R');
    await typeCode('CUA-R');
    await typeCode('CUA-R');

    expect(await screen.findByText('3 pza')).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: `Retirar ${LINED} del carrito` })).toHaveLength(1);
    await expectTotals({ subtotal: '$150.00', tax: '$24.00', total: '$174.00' });
  });

  it('el Enter del lector no oprime el botón que tenga el foco', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);

    const enter = await typeCode('AZU-1');

    expect(enter?.preventDefault).toHaveBeenCalledTimes(1);
    expect(enter?.stopPropagation).toHaveBeenCalledTimes(1);
  });

  it('lo escrito en el buscador no se toma como lectura', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);

    const enter = await typeCode('AZU-1', { target: TEXT_FIELD });

    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.queryByText(/Se agregó/)).toBeNull();
    expect(enter?.preventDefault).not.toHaveBeenCalled();
  });

  it('una cantidad escrita en su campo no se toma como lectura', async () => {
    const db = device();
    // Una presentación cuyo código es justo lo que se va a escribir como cantidad.
    await db.execute("UPDATE ope_variante SET sku = '125' WHERE id = 'pencil-2'");
    await renderSale(db);
    await add(LINED);
    await screen.findByText('1 pza');
    await setQuantity(LINED, '125');

    await typeCode('125', { target: TEXT_FIELD });
    await fireEvent.press(button('Guardar'));

    expect(await screen.findByText('125 pza')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: `Retirar ${PENCIL} del carrito` })).toBeNull();
    expect(screen.queryByText(/Se agregó/)).toBeNull();
  });

  it('lo tecleado a mano, despacio y sin campo, no se toma como lectura', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);

    await typeCode('AZU-1', { pace: PERSON_PACE });

    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.queryByText(/Ningún producto/)).toBeNull();
  });

  it('mientras se elige una presentación no se escucha el lector', async () => {
    await renderSale(device());
    await fireEvent.press(await tile(NOTEBOOK));
    await screen.findByRole('button', { name: `Agregar ${LINED}` });

    await typeCode('AZU-1');

    expect(keyListeners).toHaveLength(0);
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    await typeCode('AZU-1');

    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
  });

  it('quien solo consulta el catálogo no tiene lector: sus teclas no se escuchan', async () => {
    await renderSale(device(), [SEE_PRODUCTS, SEE_CUSTOMERS]);
    await screen.findByRole('button', { name: `${SUGAR}, $187.90` });

    await typeCode('AZU-1');

    expect(keyListeners).toHaveLength(0);
    expect(screen.queryByRole('button', { name: SCAN })).toBeNull();
    expect(screen.queryByText(/Se agregó/)).toBeNull();
  });

  it('quien vende sin permiso sobre el catálogo también lee, del dispositivo', async () => {
    const { api } = await renderSale(device(), [SELL]);
    await tile(NOTEBOOK);

    await typeCode('AZU-1');

    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
    expect(api.requestsTo('GET /products/')).toHaveLength(0);
  });
});

describe('cámara del dispositivo', () => {
  let clock: jest.SpyInstance;

  beforeEach(() => {
    clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockAhead);
  });

  afterEach(() => clock.mockRestore());

  /** La cámara pasa un buen rato sin entregar cuadros: eso no dice que el producto se retiró. */
  const longSilence = () => {
    clockAhead += TEN_MINUTES_MS;
  };

  it('no se enciende hasta que la persona lo pide', async () => {
    const request = setCameraPermission({
      ...CAMERA_GRANTED,
      granted: false,
      status: 'undetermined',
    });
    await renderSale(device());
    await tile(NOTEBOOK);

    expect(screen.queryByTestId(CAMERA)).toBeNull();
    expect(request).not.toHaveBeenCalled();

    await openCamera();

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('un código a la vista agrega su presentación y lo avisa en la misma ventana', async () => {
    await renderSale(device());
    await openCamera();

    await showToCamera('CUA-C');

    expect(await screen.findByText(`Se agregó ${SQUARED}.`)).toBeOnTheScreen();
    // La ventana sigue abierta para el siguiente y dice cuánto lleva el carrito.
    expect(screen.getByTestId(CAMERA)).toBeOnTheScreen();
    expect(await screen.findByText('Carrito (1) · $60.00')).toBeOnTheScreen();
    await expectTotals({ subtotal: '$51.72', tax: '$8.28', total: '$60.00' });
  });

  it('muchos cuadros del mismo código agregan una sola pieza', async () => {
    await renderSale(device());
    await openCamera();

    for (let index = 0; index < 12; index += 1) {
      await showToCamera('CUA-R');
    }

    expect(await screen.findByText('1 pza')).toBeOnTheScreen();
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });

  it('los cuadros que llegan juntos agregan una sola pieza', async () => {
    await renderSale(device());
    await openCamera();

    await showTogether('CUA-R', 'CUA-R', 'CUA-R');

    expect(await screen.findByText('1 pza')).toBeOnTheScreen();
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });

  it('esperar no suma otra pieza: una pausa larga de la cámara no rearma la lectura', async () => {
    await renderSale(device());
    await openCamera();
    await showToCamera('CUA-R');

    longSilence();
    await showToCamera('CUA-R');
    await showToCamera('CUA-R');
    longSilence();
    await showToCamera('CUA-R');

    expect(await screen.findByText('1 pza')).toBeOnTheScreen();
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
  });

  it('solo «Escanear siguiente» suma otra pieza del mismo código', async () => {
    await renderSale(device());
    await openCamera();
    expect(screen.queryByRole('button', { name: SCAN_NEXT })).toBeNull();
    await showToCamera('CUA-R');
    await showToCamera('CUA-R');

    await scanNext();
    await showToCamera('CUA-R');
    await showToCamera('CUA-R');
    await scanNext();
    await showToCamera('CUA-R');

    expect(await screen.findByText('3 pza')).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: `Retirar ${LINED} del carrito` })).toHaveLength(1);
    await expectTotals({ subtotal: '$150.00', tax: '$24.00', total: '$174.00' });
  });

  it('con dos códigos a la vista se lee uno; el otro espera a «Escanear siguiente»', async () => {
    await renderSale(device());
    await openCamera();

    for (let index = 0; index < 5; index += 1) {
      await showToCamera('CUA-R');
      await showToCamera('AZU-1');
    }

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
    expect(screen.queryByText('1 kg')).toBeNull();

    await scanNext();
    await showToCamera('AZU-1');
    await showToCamera('CUA-R');

    await expectTotals({ subtotal: '$237.90', tax: '$8.00', total: '$245.90' });
    expect(screen.getByText('1 pza')).toBeOnTheScreen();
    expect(screen.getByText('1 kg')).toBeOnTheScreen();
  });

  it('un código sin producto lo avisa en la ventana y no agrega nada', async () => {
    await renderSale(device());
    await openCamera();

    await showToCamera('7501000000000');

    expect(await screen.findByText(NOT_FOUND('7501000000000'))).toBeOnTheScreen();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
    expect(screen.getByTestId(CAMERA)).toBeOnTheScreen();
  });

  it('un código sin producto no cambia el carrito, por más que siga a la vista', async () => {
    await renderSale(device());
    await add(SUGAR);
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
    await openCamera();

    await showToCamera('7501000000000');
    await screen.findByText(NOT_FOUND('7501000000000'));
    longSilence();
    await showToCamera('7501000000000');
    await showToCamera('AZU-1');

    // Tampoco pasa el código bueno que llegó detrás: la lectura sigue en pausa.
    expect(screen.getByText(NOT_FOUND('7501000000000'))).toBeOnTheScreen();
    expect(screen.getByText('1 kg')).toBeOnTheScreen();
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });

    await scanNext();
    await showToCamera('CUA-R');

    expect(await screen.findByText(`Se agregó ${LINED}.`)).toBeOnTheScreen();
    await expectTotals({ subtotal: '$237.90', tax: '$8.00', total: '$245.90' });
  });

  it('si el código es de más de una presentación, cierra la cámara y pregunta cuál', async () => {
    const db = device();
    await seedSameCode(db);
    await renderSale(db);
    await openCamera();

    await showToCamera('LAP-2');

    expect(await screen.findByRole('button', { name: 'Agregar Borrador' })).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: `Agregar ${PENCIL}` }));

    expect(
      await screen.findByRole('button', { name: `Retirar ${PENCIL} del carrito` }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Retirar Borrador del carrito' })).toBeNull();
  });

  it('mientras se elige entre varias presentaciones no entra ninguna otra lectura', async () => {
    const db = device();
    await seedSameCode(db);
    await renderSale(db);
    await openCamera();

    // El código ambiguo, repetido, y uno bueno detrás: todo en el mismo instante.
    await showTogether('LAP-2', 'LAP-2', 'CUA-R');

    expect(await screen.findByRole('button', { name: 'Agregar Borrador' })).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Agregar Borrador' }));

    // Entra solo lo elegido, una pieza.
    expect(
      await screen.findByRole('button', { name: 'Retirar Borrador del carrito' }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: `Retirar ${PENCIL} del carrito` })).toBeNull();
    expect(screen.queryByRole('button', { name: `Retirar ${LINED} del carrito` })).toBeNull();
    expect(screen.getAllByText(/^1 pza$/)).toHaveLength(1);

    // Volver a abrir la cámara es pedir otra lectura: no arranca en pausa.
    await openCamera();
    expect(screen.queryByRole('button', { name: SCAN_NEXT })).toBeNull();
    await showToCamera('CUA-R');
    expect(await screen.findByText(`Se agregó ${LINED}.`)).toBeOnTheScreen();
  });

  it('con el permiso denegado no hay cámara ni lectura, y el catálogo sigue sirviendo', async () => {
    const request = setCameraPermission({ ...CAMERA_GRANTED, granted: false, status: 'denied' });
    await renderSale(device());
    await openCamera();

    expect(await screen.findByText('Sin permiso para usar la cámara')).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA)).toBeNull();
    await fireEvent.press(button('Permitir la cámara'));
    expect(request).toHaveBeenCalledTimes(1);

    await fireEvent.press(button('Listo'));
    await add(SUGAR);

    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
  });

  it('con el permiso bloqueado ofrece abrir los ajustes y no vuelve a pedirlo', async () => {
    const request = setCameraPermission({
      ...CAMERA_GRANTED,
      granted: false,
      status: 'denied',
      canAskAgain: false,
    });
    await renderSale(device());

    await openCamera();

    expect(await screen.findByRole('button', { name: 'Abrir ajustes' })).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('si el dispositivo no tiene cámara que sirva, lo dice', async () => {
    await renderSale(device());
    await openCamera();

    await fireEvent(screen.getByTestId(CAMERA), 'mountError', { message: 'sin cámara' });

    expect(await screen.findByText('La cámara no está disponible')).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA)).toBeNull();
    expect(screen.getByText(EMPTY_CART)).toBeOnTheScreen();
  });

  it('cancelar apaga la cámara y deja el carrito como estaba', async () => {
    await renderSale(device());
    await add(SUGAR);
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
    await openCamera();

    await fireEvent.press(button('Listo'));

    expect(screen.queryByTestId(CAMERA)).toBeNull();
    await expectTotals({ subtotal: '$187.90', tax: '$0.00', total: '$187.90' });
  });

  it('al volver a abrirla no queda el aviso de la lectura anterior', async () => {
    await renderSale(device());
    await openCamera();
    await showToCamera('7501000000000');
    await screen.findByText(NOT_FOUND('7501000000000'));
    await fireEvent.press(button('Listo'));

    await openCamera();

    expect(screen.queryByText(NOT_FOUND('7501000000000'))).toBeNull();
  });

  it('quien solo consulta el catálogo no tiene botón de escanear', async () => {
    await renderSale(device(), [SEE_PRODUCTS, SEE_CUSTOMERS]);
    await screen.findByRole('button', { name: `${SUGAR}, $187.90` });

    expect(screen.queryByRole('button', { name: SCAN })).toBeNull();
    expect(screen.queryByTestId(CAMERA)).toBeNull();
  });

  it('en el teléfono se escanea desde la barra del carrito', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderSale(device());
    await tile(NOTEBOOK);

    await openCamera();
    await showToCamera('AZU-1');

    // El total se ve en la ventana de la cámara y en la barra que queda debajo.
    expect(await screen.findAllByText('Carrito (1) · $187.90')).toHaveLength(2);
    await fireEvent.press(button('Listo'));
    expect(await screen.findByRole('button', { name: 'Carrito (1) · $187.90' })).toBeOnTheScreen();
  });

  it('en una tableta angosta también, sin quitarle lugar al catálogo', async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
    await renderSale(device());
    await tile(NOTEBOOK);

    await openCamera();
    await showToCamera('CUA-C');

    expect(await screen.findByText(`Se agregó ${SQUARED}.`)).toBeOnTheScreen();
  });
});

const ADD_CUSTOMER = 'Agregar cliente';
const IN_CART = / en el carrito$/;

const renderQuick = (db: TestDatabase, permissions: string[] = SELLER) =>
  renderSale(db, permissions, {}, 'quick');

/** Lo que el mosaico de un producto lleva contado: a la vista y dicho al final de su nombre. */
async function expectCounted(product: string, count: string): Promise<void> {
  await waitFor(async () =>
    expect((await tile(product)).props.accessibilityLabel).toMatch(
      new RegExp(`, ${count.replace('.', '\\.')} en el carrito$`),
    ),
  );
  expect(within(await tile(product)).getByText(count)).toBeOnTheScreen();
}

async function expectNotCounted(product: string): Promise<void> {
  expect((await tile(product)).props.accessibilityLabel).not.toMatch(IN_CART);
}

describe('venta rápida: cuánto va de cada producto', () => {
  it('vendiendo de la forma completa el mosaico no cuenta nada', async () => {
    await renderSale(device());
    await add(SUGAR);
    await add(SUGAR);
    await screen.findByText('2 kg');

    await expectNotCounted(SUGAR);
    expect(within(await tile(SUGAR)).queryByText('2')).toBeNull();
  });

  it('cada toque se cuenta en su mosaico y no en los demás', async () => {
    await renderQuick(device());
    await expectNotCounted(SUGAR);

    await add(SUGAR);
    await expectCounted(SUGAR, '1');
    await add(SUGAR);

    await expectCounted(SUGAR, '2');
    await expectNotCounted(PENCIL);
    await expectNotCounted(NOTEBOOK);
  });

  it('suma las presentaciones del mismo producto', async () => {
    await renderQuick(device());

    await add(LINED);
    await add(SQUARED);
    await add(LINED);

    await expectCounted(NOTEBOOK, '3');
  });

  it('lo que se vende a granel se cuenta con sus decimales', async () => {
    await renderQuick(device());
    await add(SUGAR);
    await screen.findByText('1 kg');

    await setQuantity(SUGAR, '1.335');
    await fireEvent.press(button('Guardar'));

    await expectCounted(SUGAR, '1.335');
  });

  it('al retirar la partida el mosaico deja de contar', async () => {
    await renderQuick(device());
    await add(SUGAR);
    await expectCounted(SUGAR, '1');

    await fireEvent.press(button(`Retirar ${SUGAR} del carrito`));

    await waitFor(async () =>
      expect((await tile(SUGAR)).props.accessibilityLabel).not.toMatch(IN_CART),
    );
    expect(within(await tile(SUGAR)).queryByText('1')).toBeNull();
  });

  it.each([
    ['un teléfono', COMPACT_TEST_WIDTH],
    ['una tableta angosta', EXPANDED_TEST_WIDTH],
  ])('en %s también se cuenta, con el carrito cerrado', async (_name, width) => {
    await setWindowWidth(width);
    await renderQuick(device());

    await add(SUGAR);
    await add(SUGAR);

    await expectCounted(SUGAR, '2');
    expect(screen.queryByTestId('sale-total')).toBeNull();
  });

  it('la venta rápida no le da la venta a quien solo consulta el catálogo', async () => {
    await renderQuick(device(), [SEE_PRODUCTS, SEE_CUSTOMERS]);

    await fireEvent.press(await screen.findByRole('button', { name: `${SUGAR}, $187.90` }));

    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/sugar');
    expect(screen.queryByRole('button', { name: /^Agregar / })).toBeNull();
    expect(screen.queryByText('Carrito')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cobrar' })).toBeNull();
    expect(screen.queryByTestId('sale-total')).toBeNull();
  });

  it('ni le muestra nada a quien no vende ni ve el catálogo', async () => {
    await renderQuick(device(), [SEE_CUSTOMERS]);

    expect(await screen.findByText('No disponible')).toBeOnTheScreen();
    await settle();
    expect(screen.queryByText(SUGAR)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cobrar' })).toBeNull();
  });
});

describe('venta rápida: el cliente espera plegado', () => {
  const addCustomer = () => screen.queryByRole('button', { name: ADD_CUSTOMER });

  it('vendiendo de la forma completa el cliente está a la vista, sin «Agregar cliente»', async () => {
    await renderSale(device());
    await tile(NOTEBOOK);

    expect(screen.getByRole('combobox', CUSTOMER_FIELD)).toBeOnTheScreen();
    expect(addCustomer()).toBeNull();
  });

  it('el cliente no ocupa lugar hasta que se pide, y no se consulta a nadie antes', async () => {
    const { api } = await renderQuick(device());
    await add(LINED);
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });

    expect(screen.queryByRole('combobox', CUSTOMER_FIELD)).toBeNull();
    expect(api.requestsTo(CUSTOMERS)).toHaveLength(0);

    await fireEvent.press(button(ADD_CUSTOMER));

    expect(await screen.findByRole('combobox', CUSTOMER_FIELD)).toBeOnTheScreen();
    expect(addCustomer()).toBeNull();
  });

  it('el cliente elegido cuenta igual: su descuento se aplica y queda a la vista', async () => {
    await renderQuick(device());
    await add(LINED);
    await fireEvent.press(button(ADD_CUSTOMER));

    await chooseCustomer(VIP);

    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });
    expect(screen.getByRole('combobox', CUSTOMER_FIELD)).toHaveAccessibilityValue({ text: VIP });
    expect(addCustomer()).toBeNull();
  });

  it('al quitar el cliente se va su descuento y el campo se pliega otra vez', async () => {
    await renderQuick(device());
    await add(LINED);
    await fireEvent.press(button(ADD_CUSTOMER));
    await chooseCustomer(VIP);
    await expectTotals({ subtotal: '$51.00', discount: '$7.25', tax: '$7.00', total: '$50.75' });

    await fireEvent.press(screen.getByRole('combobox', CUSTOMER_FIELD));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Sin selección' }));

    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });
    expect(await screen.findByRole('button', { name: ADD_CUSTOMER })).toBeOnTheScreen();
    expect(screen.queryByRole('combobox', CUSTOMER_FIELD)).toBeNull();
  });

  it('sin permiso de ver clientes no hay «Agregar cliente» ni se piden', async () => {
    const { api } = await renderQuick(device(), [SELL]);

    await add(LINED);
    await expectTotals({ subtotal: '$50.00', tax: '$8.00', total: '$58.00' });

    expect(addCustomer()).toBeNull();
    expect(screen.queryByRole('combobox', CUSTOMER_FIELD)).toBeNull();
    expect(api.requestsTo(CUSTOMERS)).toHaveLength(0);
  });

  it('en el teléfono se pide dentro del carrito, y cerrarlo conserva al cliente', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderQuick(device());
    await add(SUGAR);
    expect(addCustomer()).toBeNull();

    await fireEvent.press(await screen.findByRole('button', { name: 'Carrito (1) · $187.90' }));
    await fireEvent.press(await screen.findByRole('button', { name: ADD_CUSTOMER }));
    await chooseCustomer(REGULAR);
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Carrito (1) · $187.90' }));

    await waitFor(() =>
      expect(screen.getByRole('combobox', CUSTOMER_FIELD)).toHaveAccessibilityValue({
        text: REGULAR,
      }),
    );
    expect(addCustomer()).toBeNull();
  });
});
