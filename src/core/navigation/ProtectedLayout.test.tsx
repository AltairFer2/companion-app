import { act, screen, waitFor } from '@testing-library/react-native';

import type { CatalogRow } from '@/core/api';
import { TestDatabase } from '@/core/sync/testDatabase';
import { createMemoryUnitStorage, createSignedInStore, renderWithApp } from '@/core/testing';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { LOCAL_RESOURCES, ProtectedLayout } from './ProtectedLayout';

/** La base local que abre el marco en cada prueba. */
const mockLocal: { database: TestDatabase | null } = { database: null };

jest.mock('@/core/sync/database', () => ({
  openDatabase: () => {
    if (!mockLocal.database) {
      throw new Error('La prueba no preparó su base local.');
    }
    return mockLocal.database.opened();
  },
}));

// El marco dibuja la ruta activa: aquí siempre es Inicio.
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/',
  Redirect: () => null,
  Slot: () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react');
    const { HomeScreen } = jest.requireActual<typeof import('./HomeScreen')>('./HomeScreen');
    return createElement(HomeScreen);
  },
}));

const UNITS: CatalogRow[] = [
  { id: 1, key: 'pieza', name: 'Pieza' },
  { id: 2, key: 'kilogramo', name: 'Kilogramo' },
];

/** Tiempo para que salga una petición de más, si la hubiera. */
const SETTLE_MS = 50;

describe('ProtectedLayout', () => {
  const originalEnv = { ...process.env };

  beforeAll(() => {
    process.env.EXPO_PUBLIC_COMPANION_ENV = 'dev';
    process.env.EXPO_PUBLIC_API_URL = 'http://api.test';
  });
  afterAll(() => {
    process.env = originalEnv;
  });
  beforeEach(() => setWindowWidth(EXPANDED_TEST_WIDTH));

  it('en Inicio, si los catálogos fallaron por abrir sin red, al volver la conexión se piden una sola vez y se guarda la copia de unidades', async () => {
    const database = new TestDatabase(LOCAL_RESOURCES.map(([, local]) => local));
    mockLocal.database = database;
    const storage = createMemoryUnitStorage();
    let reachable = false;
    const { store, api } = await createSignedInStore([], {
      'GET /catalogs/': () => {
        if (!reachable) {
          throw new TypeError('Network request failed');
        }
        return { body: { units: UNITS } };
      },
    });

    await renderWithApp(<ProtectedLayout />, store, storage);

    // Abre en Inicio sin red y sin copia: la petición sale y falla.
    expect(await screen.findByText('Hola, Ana López')).toBeOnTheScreen();
    await waitFor(() => expect(api.requestsTo('GET /catalogs/')).toHaveLength(1));
    expect(storage.current()).toBeNull();

    // Vuelve la conexión sin que la persona salga de Inicio.
    reachable = true;
    await act(async () => database.emitStatus({ connected: true }));

    await waitFor(() => expect(storage.current()).toEqual(UNITS));
    await act(() => new Promise((resolve) => setTimeout(resolve, SETTLE_MS)));
    expect(api.requestsTo('GET /catalogs/')).toHaveLength(2);
    expect(screen.getByText('Hola, Ana López')).toBeOnTheScreen();
  });
});
