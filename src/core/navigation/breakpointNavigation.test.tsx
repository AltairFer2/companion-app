/**
 * Girar la tableta o redimensionar la ventana cruza los 768 px, donde el marco
 * cambia el menú fijo por el cajón, y los 1024 px, donde el carrito pasa de la
 * barra al costado. Aquí corre el enrutador de verdad, sin simularlo, con el
 * marco, las rutas y las pantallas de la app: la persona se queda donde estaba.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Slot } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import { TestDatabase } from '@/core/sync/testDatabase';
import type { SaleMode } from '@/core/settings';
import {
  createMemorySaleModeStorage,
  createMemoryUnitStorage,
  createSignedInStore,
} from '@/core/testing';
import {
  COMPACT_TEST_WIDTH,
  EXPANDED_TEST_WIDTH,
  setWindowWidth,
  WIDE_TEST_WIDTH,
} from '@/ui/testing/window';

import { LOCAL_RESOURCES, ProtectedLayout } from './ProtectedLayout';
import { AppProviders } from './RootLayout';
import { HomeRoute, ResourceCreateRoute, ResourceListRoute } from './routes';

/** La base local que abre el marco, y cuántas veces la abrió. */
const mockLocal: { database: TestDatabase | null; opened: number } = { database: null, opened: 0 };

jest.mock('@/core/sync/database', () => ({
  openDatabase: () => {
    if (!mockLocal.database) {
      throw new Error('La prueba no preparó su base local.');
    }
    mockLocal.opened += 1;
    return mockLocal.database.opened();
  },
}));

const PERMISSIONS = [
  'ventas.venta.crear',
  'catalogo.producto.ver',
  'catalogo.categoria.ver',
  'catalogo.categoria.crear',
];
const PRODUCTS = '/catalog/products';
const CATEGORIES = '/catalog/categories';

const COMPACT = COMPACT_TEST_WIDTH;
const EXPANDED = EXPANDED_TEST_WIDTH;
const DIRECTIONS = [
  ['al ensanchar', COMPACT, EXPANDED],
  ['al angostar', EXPANDED, COMPACT],
] as const;

function device(): TestDatabase {
  const db = new TestDatabase(LOCAL_RESOURCES.map(([, local]) => local));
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
  db.emitStatus({ connected: true });
  return db;
}

/**
 * Abre la app en una dirección, con sesión y con el ancho de ventana dado. Sin
 * forma de vender, el equipo vende de la forma completa.
 */
async function openApp(initialUrl: string, width: number, saleMode: SaleMode | null = null) {
  mockLocal.database = device();
  mockLocal.opened = 0;
  await setWindowWidth(width);
  const { store } = await createSignedInStore(PERMISSIONS, {
    'GET /catalogs/': () => ({ body: { units: [{ id: 1, key: 'pieza', name: 'Pieza' }] } }),
  });
  const unitStorage = createMemoryUnitStorage();
  const saleModeStorage = createMemorySaleModeStorage(saleMode);
  return renderRouter(
    {
      _layout: function Root() {
        return (
          <AppProviders saleModeStorage={saleModeStorage} store={store} unitStorage={unitStorage}>
            <Slot />
          </AppProviders>
        );
      },
      '(app)/_layout': ProtectedLayout,
      '(app)/index': HomeRoute,
      '(app)/[module]/[resource]/index': ResourceListRoute,
      '(app)/[module]/[resource]/new': ResourceCreateRoute,
    },
    { initialUrl },
  );
}

const heading = (name: string) => screen.findByRole('heading', { name });
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));

const originalEnv = { ...process.env };

beforeAll(() => {
  process.env.EXPO_PUBLIC_COMPANION_ENV = 'dev';
  process.env.EXPO_PUBLIC_API_URL = 'http://api.test';
});
afterAll(() => {
  process.env = originalEnv;
});
afterEach(() => jest.useRealTimers());

describe('cruzar los 768 px', () => {
  describe.each(DIRECTIONS)('%s', (_direction, from, to) => {
    it.each([
      ['Productos', PRODUCTS],
      ['Categorías', CATEGORIES],
    ])('desde %s la app se queda en esa pantalla', async (title, path) => {
      const app = await openApp('/', from);
      expect(await screen.findByText('Hola, Ana López')).toBeOnTheScreen();
      // Se llega como en la app: desde Inicio, por el menú.
      if (from === COMPACT) {
        await press('Abrir menú');
      }
      await fireEvent.press(screen.getByRole('link', { name: title }));
      expect(await heading(title)).toBeOnTheScreen();

      await setWindowWidth(to);

      expect(app.getPathname()).toBe(path);
      expect(await heading(title)).toBeOnTheScreen();
      expect(screen.queryByText('Hola, Ana López')).toBeNull();
      // Y vuelve al ancho del principio sin moverse.
      await setWindowWidth(from);
      expect(app.getPathname()).toBe(path);
    });

    it('la venta en curso y la búsqueda de Productos siguen en pantalla', async () => {
      const app = await openApp(PRODUCTS, from);
      await press(/^Agregar Lápiz/);
      expect(await screen.findByText('Carrito (1) · $10.00')).toBeOnTheScreen();
      const search = 'Buscar producto por nombre, marca o SKU';
      await fireEvent.changeText(screen.getByLabelText(search), 'Láp');

      await setWindowWidth(to);

      expect(app.getPathname()).toBe(PRODUCTS);
      expect(screen.getByText('Carrito (1) · $10.00')).toBeOnTheScreen();
      expect(screen.getByLabelText(search)).toHaveDisplayValue('Láp');
      await press(/^Agregar Lápiz/);
      expect(await screen.findByText('Carrito (1) · $20.00')).toBeOnTheScreen();
    });

    it('el lector abierto sigue abierto y en pausa, sin leer otra vez', async () => {
      await openApp(PRODUCTS, from);
      await press('Escanear código');
      await fireEvent(await screen.findByTestId('sale-camera'), 'barcodeScanned', {
        data: 'LAP-2',
      });
      expect(await screen.findByText('Se agregó Lápiz.')).toBeOnTheScreen();

      await setWindowWidth(to);

      expect(screen.getByTestId('sale-camera').props.onBarcodeScanned).toBeUndefined();
      expect(screen.getByText('Se agregó Lápiz.')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Escanear siguiente' })).toBeOnTheScreen();
      expect(screen.getAllByText('Carrito (1) · $10.00').length).toBeGreaterThan(0);
    });

    it('lo escrito en un formulario no se pierde', async () => {
      const app = await openApp(`${CATEGORIES}/new`, from);
      await fireEvent.changeText(await screen.findByLabelText(/^Nombre/), 'Mochilas');

      await setWindowWidth(to);

      expect(app.getPathname()).toBe(`${CATEGORIES}/new`);
      expect(screen.getByLabelText(/^Nombre/)).toHaveDisplayValue('Mochilas');
    });

    it('la base local no se cierra ni se abre otra vez', async () => {
      await openApp(PRODUCTS, from);
      await heading('Productos');
      expect(mockLocal.opened).toBe(1);

      await setWindowWidth(to);
      await act(async () => undefined);

      expect(mockLocal.opened).toBe(1);
    });
  });
});

const WIDE = WIDE_TEST_WIDTH;
const BELOW_WIDE = WIDE_TEST_WIDTH - 1;
/** A 768 px cambia el menú; a 1024 px el carrito pasa de la barra al costado. */
const CROSSINGS = [
  ['de 767 a 768 px', COMPACT, EXPANDED],
  ['de 768 a 767 px', EXPANDED, COMPACT],
  ['de 1023 a 1024 px', BELOW_WIDE, WIDE],
  ['de 1024 a 1023 px', WIDE, BELOW_WIDE],
] as const;

const GREETING = 'Hola, Ana López';
const ADD_PENCIL = /^Agregar Lápiz/;

/** Va a una pantalla por el menú, que en una pantalla angosta está en el cajón. */
async function goTo(title: string, width: number): Promise<void> {
  if (width < EXPANDED) {
    await press('Abrir menú');
  }
  await fireEvent.press(screen.getByRole('link', { name: title }));
}

/** El mosaico del lápiz dice cuántos van en el carrito: así se ve vendiendo rápido. */
const expectInCart = async (count: number) =>
  expect(
    await screen.findByRole('button', {
      name: new RegExp(`^Agregar Lápiz, .*${count} en el carrito$`),
    }),
  ).toBeOnTheScreen();

/**
 * Lo mismo, pero entrando por `/`, que desde la venta rápida decide a dónde se
 * llega: cruzar un ancho no vuelve a decidirlo, ni en Productos ni en Inicio.
 */
describe.each(CROSSINGS)('entrar por la ruta de inicio y cruzar %s', (_crossing, from, to) => {
  it('quien vende rápido entra a Productos y ahí sigue, con su carrito', async () => {
    const app = await openApp('/', from, 'quick');
    expect(await heading('Productos')).toBeOnTheScreen();
    expect(app.getPathname()).toBe(PRODUCTS);
    await press(ADD_PENCIL);
    await expectInCart(1);

    await setWindowWidth(to);

    expect(app.getPathname()).toBe(PRODUCTS);
    expect(screen.queryByText(GREETING)).toBeNull();
    await expectInCart(1);
    await press(ADD_PENCIL);
    await expectInCart(2);
    // Y vuelve al ancho del principio sin moverse ni perder nada.
    await setWindowWidth(from);
    expect(app.getPathname()).toBe(PRODUCTS);
    await expectInCart(2);
    expect(mockLocal.opened).toBe(1);
  });

  it('de vuelta en Inicio, cruzar no lo regresa a Productos ni vacía el carrito', async () => {
    const app = await openApp('/', from, 'quick');
    expect(await heading('Productos')).toBeOnTheScreen();
    await press(ADD_PENCIL);
    await expectInCart(1);
    await goTo('Inicio', from);
    expect(await screen.findByText(GREETING)).toBeOnTheScreen();
    expect(app.getPathname()).toBe('/');

    await setWindowWidth(to);

    expect(app.getPathname()).toBe('/');
    expect(screen.getByText(GREETING)).toBeOnTheScreen();
    await setWindowWidth(from);
    expect(app.getPathname()).toBe('/');
    expect(screen.getByText(GREETING)).toBeOnTheScreen();
    // El carrito esperó en Productos.
    await goTo('Productos', from);
    expect(app.getPathname()).toBe(PRODUCTS);
    await expectInCart(1);
  });

  it('quien vende de la forma completa entra a Inicio y ahí sigue', async () => {
    const app = await openApp('/', from);
    expect(await screen.findByText(GREETING)).toBeOnTheScreen();

    await setWindowWidth(to);

    expect(app.getPathname()).toBe('/');
    expect(screen.getByText(GREETING)).toBeOnTheScreen();
    await setWindowWidth(from);
    expect(app.getPathname()).toBe('/');
    expect(screen.getByText(GREETING)).toBeOnTheScreen();
  });
});
