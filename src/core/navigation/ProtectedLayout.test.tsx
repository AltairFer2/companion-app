import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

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

// El marco dibuja la ruta activa: aquí siempre es la raíz, con la entrada real
// de la app, que necesita lo que el marco le pone alrededor.
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/',
  Redirect: () => null,
  Slot: () => {
    const { createElement } = jest.requireActual<typeof import('react')>('react');
    const { HomeRoute } = jest.requireActual<typeof import('./routes')>('./routes');
    return createElement(HomeRoute);
  },
}));

const UNITS: CatalogRow[] = [
  { id: 1, key: 'pieza', name: 'Pieza' },
  { id: 2, key: 'kilogramo', name: 'Kilogramo' },
];

/** Tiempo para que salga una petición de más, si la hubiera. */
const SETTLE_MS = 50;

const SIGN_OUT = 'Cerrar sesión';
const LEAVE_DIALOG = 'sync-leave-dialog';

/** Una marca dada de alta sin conexión, como queda en la cola. */
function unsavedBrand(): CrudEntry[] {
  return [
    {
      table: 'ope_marca',
      id: 'marca-1',
      op: UpdateType.PUT,
      opData: { nombre: 'Norma', id_estatus_fk: 1 },
      clientId: 1,
    } as unknown as CrudEntry,
  ];
}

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

  describe('cerrar sesión', () => {
    async function openApp() {
      const database = new TestDatabase(LOCAL_RESOURCES.map(([, local]) => local));
      mockLocal.database = database;
      const { store } = await createSignedInStore([], {
        'GET /catalogs/': () => ({ body: { units: UNITS } }),
        'POST /auth/logout/': () => ({ status: 204 }),
      });
      await renderWithApp(<ProtectedLayout />, store);
      expect(await screen.findByText('Hola, Ana López')).toBeOnTheScreen();
      return { database, store };
    }

    it('sin cambios pendientes sale de inmediato y vacía la base', async () => {
      const { database, store } = await openApp();

      await fireEvent.press(screen.getByRole('button', { name: SIGN_OUT }));

      await waitFor(() => expect(store.getState().status).toBe('signedOut'));
      expect(screen.queryByTestId(LEAVE_DIALOG)).toBeNull();
      await waitFor(() => expect(database.cleared).toBe(true));
      expect(store.getState()).toEqual({ status: 'signedOut', notice: undefined });
    });

    it('con cambios sin subir pregunta antes; cancelar deja la sesión como estaba', async () => {
      const { database, store } = await openApp();
      database.enqueue(unsavedBrand());

      await fireEvent.press(screen.getByRole('button', { name: SIGN_OUT }));

      expect(await screen.findByTestId(LEAVE_DIALOG)).toBeOnTheScreen();
      expect(store.getState().status).toBe('signedIn');
      await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
      expect(screen.queryByTestId(LEAVE_DIALOG)).toBeNull();
      expect(store.getState().status).toBe('signedIn');
      expect(database.closed).toBe(false);
    });

    it('con cambios sin subir, «Salir y dejar pendientes en este dispositivo» sale y conserva la base', async () => {
      const { database, store } = await openApp();
      database.enqueue(unsavedBrand());
      await fireEvent.press(screen.getByRole('button', { name: SIGN_OUT }));
      await screen.findByTestId(LEAVE_DIALOG);

      await fireEvent.press(
        screen.getByRole('button', { name: 'Salir y dejar pendientes en este dispositivo' }),
      );

      await waitFor(() => expect(store.getState().status).toBe('signedOut'));
      await waitFor(() => expect(database.closed).toBe(true));
      expect(database.cleared).toBe(false);
      expect(database.queued).toHaveLength(1);
      await waitFor(() => expect(store.getState()).toMatchObject({ keptChanges: 1 }));
    });
  });
});
