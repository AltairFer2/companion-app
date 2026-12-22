import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { SessionStore, useSessionStore, useSessionSummary } from '@/core/auth';
import { t } from '@/core/i18n';
import type { FakeHandler, FakeResponse } from '@/core/testing';
import {
  createFakeApi,
  createFakeIdentity,
  createGrant,
  createMemoryStorage,
  createSignedInStore,
  renderWithApp,
  TEST_API_URL,
} from '@/core/testing';
import { Text } from '@/ui';

import { SyncProvider, useLocalSource, useSyncStatus } from './SyncProvider';
import { TestDatabase } from './testDatabase';
import type { LocalTable } from './types';

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};
const BRAND_ID = 'marca-1';
const TOKEN = {
  token: 'token-de-sync',
  expires_at: '2026-12-18T12:15:00Z',
  endpoint: 'http://powersync.test',
};

function Status() {
  const status = useSyncStatus();
  return <Text>{status?.connected ? 'en línea' : 'sin conexión'}</Text>;
}

async function renderSync(upload?: FakeHandler) {
  const db = new TestDatabase([BRANDS]);
  db.seed('ope_marca', { id: BRAND_ID, nombre: 'Norma', id_estatus_fk: 1, version: 3 });
  const { store, api } = await createSignedInStore([], {
    'POST /sync/token/': () => ({ body: TOKEN }),
    ...(upload ? { 'POST /sync/upload/': upload } : {}),
  });
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={() => db.opened()}
      resources={[['/brands/', BRANDS]]}
    >
      <Status />
    </SyncProvider>,
    store,
  );
  await screen.findByText('sin conexión');
  return { db, api };
}

/** Una inactivación de la marca, como la guarda PowerSync en su cola. */
function deactivation(): CrudEntry[] {
  return [
    {
      table: 'ope_marca',
      id: BRAND_ID,
      op: UpdateType.PATCH,
      opData: { id_estatus_fk: 2 },
      clientId: 1,
      metadata: '{"version":3}',
    } as unknown as CrudEntry,
  ];
}

async function uploadWith(db: TestDatabase) {
  const [connection] = db.connections;
  await act(() => connection.upload({ database: db.powerSync }));
}

function rejected(code: string, message: string): FakeResponse {
  return {
    body: {
      results: [{ key: 'cliente-1:1', id: BRAND_ID, status: 'rejected', error: { code, message } }],
    },
  };
}

describe('SyncProvider', () => {
  it('se conecta con la dirección y el token que entrega la API', async () => {
    const { db, api } = await renderSync();
    await waitFor(() => expect(db.connections).toHaveLength(1));
    expect(db.connections[0].powerSyncEndpoint).toBe(TOKEN.endpoint);
    expect(api.requestsTo('POST /sync/token/')).toHaveLength(1);
  });

  it('avisa una vez cuando se pierde la conexión y se confirma', async () => {
    const { db } = await renderSync();
    await act(async () => db.emitStatus({ connected: true }));
    expect(screen.getByText('en línea')).toBeTruthy();
    expect(screen.queryByText(t('sync.offlineTitle'))).toBeNull();

    await act(async () => db.emitStatus({ connected: false }));
    expect(await screen.findByText(t('sync.offlineMessage'))).toBeTruthy();
    fireEvent.press(screen.getByText(t('sync.offlineConfirm')));
    await waitFor(() => expect(screen.queryByText(t('sync.offlineMessage'))).toBeNull());

    // Sigue sin conexión: no vuelve a avisar hasta reconectar y volver a perderla.
    await act(async () => db.emitStatus({ connected: false }));
    expect(screen.queryByText(t('sync.offlineMessage'))).toBeNull();
  });

  it('quien abrió sin conexión no recibe el aviso', async () => {
    const { db } = await renderSync();
    await act(async () => db.emitStatus({ connected: false }));
    expect(screen.queryByText(t('sync.offlineMessage'))).toBeNull();
  });

  it('sube la cola y avisa del cambio descartado por un conflicto', async () => {
    const { db, api } = await renderSync(() => rejected('conflicto_version', 'Otra versión.'));
    await waitFor(() => expect(db.connections).toHaveLength(1));
    const complete = db.enqueue(deactivation());
    await uploadWith(db);

    expect(api.requestsTo('POST /sync/upload/')[0].body).toEqual({
      operations: [
        {
          key: 'cliente-1:1',
          table: 'ope_marca',
          action: 'deactivate',
          id: BRAND_ID,
          payload: { version: 3 },
        },
      ],
    });
    // Lo rechazado se da por atendido: al bajar llega lo que quedó en el servidor.
    expect(complete).toHaveBeenCalled();
    expect(await screen.findByText(t('sync.conflict'))).toBeTruthy();
  });

  it('no manda una inactivación sin versión comprobada y avisa para repetirla', async () => {
    const { db, api } = await renderSync();
    await waitFor(() => expect(db.connections).toHaveLength(1));
    const [entry] = deactivation();
    const complete = db.enqueue([{ ...entry, metadata: '{"version":null}' } as CrudEntry]);
    await uploadWith(db);

    expect(api.requestsTo('POST /sync/upload/')).toHaveLength(0);
    expect(complete).toHaveBeenCalled();
    expect(await screen.findByText(t('sync.unverified'))).toBeTruthy();
  });

  it('avisa con el motivo de otro rechazo', async () => {
    const { db } = await renderSync(() => rejected('validacion', 'El nombre ya existe.'));
    await waitFor(() => expect(db.connections).toHaveLength(1));
    db.enqueue(deactivation());
    await uploadWith(db);
    expect(
      await screen.findByText(t('sync.rejected', { message: 'El nombre ya existe.' })),
    ).toBeTruthy();
  });

  it('una falla del servidor no da nada por atendido: se reintenta', async () => {
    const { db } = await renderSync(() => ({
      status: 503,
      body: { code: 'error', message: 'No disponible.' },
    }));
    await waitFor(() => expect(db.connections).toHaveLength(1));
    const complete = db.enqueue(deactivation());
    const [connection] = db.connections;
    await expect(connection.upload({ database: db.powerSync })).rejects.toBeDefined();
    expect(complete).not.toHaveBeenCalled();
  });

  describe('base cifrada (5.7, solo la compilación de prueba)', () => {
    async function renderEncrypted(
      transactions: CrudEntry[][],
      remove: jest.Mock<Promise<void>, []> = jest.fn(async () => undefined),
    ) {
      const db = new TestDatabase([BRANDS]);
      for (const crud of transactions) {
        db.enqueue(crud);
      }
      const { store } = await createSignedInStore([], {
        'POST /sync/token/': () => ({ body: TOKEN }),
        'POST /auth/logout/': () => ({ status: 204 }),
      });
      await renderWithApp(
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={() => db.opened(remove)}
          resources={[['/brands/', BRANDS]]}
        >
          <Status />
        </SyncProvider>,
        store,
      );
      await screen.findByText('sin conexión');
      return { db, remove, store };
    }

    it('al cerrar sesión con la cola vacía borra los datos y después el archivo y su llave', async () => {
      const remove = jest.fn(async () => {
        // El archivo se borra con la base ya vacía y cerrada.
        expect(db.cleared).toBe(true);
        expect(db.closed).toBe(true);
      });
      const { db, store } = await renderEncrypted([], remove);
      await act(() => store.signOut());
      await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    });

    it('al cerrar sesión con cambios sin subir conserva el archivo y su llave, y avisa cuántos son', async () => {
      // Un guardado con dos filas (un producto y su presentación) cuenta como un cambio.
      const { db, remove, store } = await renderEncrypted([
        [...deactivation(), ...deactivation()],
        deactivation(),
      ]);
      await act(() => store.signOut());
      expect(await screen.findByText(t('sync.keptOnSignOut', { count: 2 }))).toBeTruthy();
      expect(db.closed).toBe(true);
      expect(db.cleared).toBe(false);
      expect(remove).not.toHaveBeenCalled();
    });

    it('si el archivo no se pudo borrar, cerrar sesión termina igual', async () => {
      const remove = jest.fn(async () => {
        throw new Error('disco');
      });
      const { store } = await renderEncrypted([], remove);
      await act(() => store.signOut());
      await waitFor(() => expect(remove).toHaveBeenCalled());
      expect(store.getState().status).toBe('signedOut');
    });

    it.each([
      ['missingKey', 'sync.missingKey'],
      ['failed', 'sync.openFailed'],
    ] as const)(
      'si la base no abre (%s), muestra el estado y no entrega la base ni se conecta',
      async (reason, message) => {
        const open = jest.fn(async () => ({ status: 'locked', reason }) as const);
        const { store, api } = await createSignedInStore([]);
        await renderWithApp(
          <SyncProvider
            dbName="prueba"
            onLocalChange={jest.fn()}
            open={open}
            resources={[['/brands/', BRANDS]]}
          >
            <Status />
          </SyncProvider>,
          store,
        );
        expect(await screen.findByText(t(message))).toBeTruthy();
        expect(screen.getByText(t('sync.lockedTitle'))).toBeTruthy();
        expect(screen.queryByText('sin conexión')).toBeNull();
        expect(api.requestsTo('POST /sync/token/')).toHaveLength(0);
      },
    );

    it('si abrir la base lanza un error, muestra que no abrió', async () => {
      const open = jest.fn(async () => {
        throw new Error('op-sqlite');
      });
      const { store } = await createSignedInStore([]);
      await renderWithApp(
        <SyncProvider dbName="prueba" onLocalChange={jest.fn()} open={open} resources={[]}>
          <Status />
        </SyncProvider>,
        store,
      );
      expect(await screen.findByText(t('sync.openFailed'))).toBeTruthy();
    });
  });

  describe('de quién es la base', () => {
    async function renderOwned() {
      const opened = new Map<string, TestDatabase>();
      const open = jest.fn((_schema: unknown, filename: string) => {
        const db = new TestDatabase([BRANDS]);
        opened.set(filename, db);
        return db.opened();
      });
      const otherBusiness = createGrant([], 2);
      otherBusiness.summary.business = { ...otherBusiness.summary.business, id: 'business-2' };
      const { store } = await createSignedInStore([], {
        'POST /sync/token/': () => ({ body: TOKEN }),
        'POST /auth/switch/': () => ({ body: otherBusiness }),
        'POST /auth/logout/': () => ({ status: 204 }),
      });
      await renderWithApp(
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={open}
          resources={[['/brands/', BRANDS]]}
        >
          <Status />
        </SyncProvider>,
        store,
      );
      await screen.findByText('sin conexión');
      return { opened, store };
    }

    it('cada persona en cada negocio abre su propio archivo', async () => {
      const { opened } = await renderOwned();
      expect([...opened.keys()]).toEqual(['prueba_business-1_user-1.db']);
    });

    it('al cambiar de negocio cierra la base anterior sin borrar su cola', async () => {
      const { opened, store } = await renderOwned();
      await act(() => store.switchBusiness('business-2'));
      await waitFor(() => expect(opened.size).toBe(2));
      const previous = opened.get('prueba_business-1_user-1.db');
      expect(previous?.closed).toBe(true);
      expect(previous?.cleared).toBe(false);
      expect(opened.has('prueba_business-2_user-1.db')).toBe(true);
    });

    it('al cerrar sesión borra la base y su cola', async () => {
      const { opened, store } = await renderOwned();
      await act(() => store.signOut());
      const db = opened.get('prueba_business-1_user-1.db');
      await waitFor(() => expect(db?.cleared).toBe(true));
      expect(opened.size).toBe(1);
    });
  });

  it('al cambiar de negocio en la misma pestaña, la base anterior deja de verse y su cola no sale con el token nuevo; al volver, sube una vez', async () => {
    const FILE_1 = 'prueba_business-1_user-1.db';
    const FILE_2 = 'prueba_business-2_user-1.db';
    // Volver a abrir un archivo entrega la misma base, con su cola, como PowerSync.
    const files = new Map<string, TestDatabase>();
    const open = (_schema: unknown, filename: string) => {
      const db = files.get(filename) ?? new TestDatabase([BRANDS], filename);
      files.set(filename, db);
      return db.opened();
    };
    const secondBusiness = createGrant([], 2);
    secondBusiness.summary.business = { ...secondBusiness.summary.business, id: 'business-2' };
    const grants: Record<string, ReturnType<typeof createGrant>> = {
      'business-2': secondBusiness,
      'business-1': createGrant([], 3),
    };
    const { store, api } = await createSignedInStore([], {
      'POST /sync/token/': () => ({ body: TOKEN }),
      'POST /auth/switch/': (request) => ({
        body: grants[(request.body as { tenant_id: string }).tenant_id],
      }),
      'POST /sync/upload/': (request) => ({
        body: {
          results: (request.body as { operations: { key: string; id: string }[] }).operations.map(
            (operation) => ({ key: operation.key, id: operation.id, status: 'accepted' }),
          ),
        },
      }),
    });
    const uploads = () =>
      api.requestsTo('POST /sync/upload/').map((request) => request.headers.Authorization);
    const tokenRequests = () =>
      api.requestsTo('POST /sync/token/').map((request) => request.headers.Authorization);

    // Qué base expone la app en cada dibujo, con el token y el negocio de ese momento.
    const exposed: string[] = [];
    function Probe() {
      const session = useSessionStore();
      const summary = useSessionSummary();
      const source = useLocalSource('/brands/');
      const label = source ? (source.database as unknown as TestDatabase).label : '-';
      exposed.push(`${session.getAccessToken()}|${summary?.business.id}|${label}`);
      return null;
    }
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={open}
        resources={[['/brands/', BRANDS]]}
      >
        <Probe />
      </SyncProvider>,
      store,
    );
    await waitFor(() => expect(files.get(FILE_1)?.connections).toHaveLength(1));
    const first = files.get(FILE_1) as TestDatabase;
    const complete = first.enqueue(deactivation());

    // --- Cambio al negocio 2 ---
    await act(() => store.switchBusiness('business-2'));
    await waitFor(() => expect(files.get(FILE_2)?.connections).toHaveLength(1));
    const afterSwitch = exposed.filter((entry) => entry.startsWith('access-2|'));
    expect(afterSwitch.length).toBeGreaterThan(0);
    expect(afterSwitch.every((entry) => !entry.endsWith(`|${FILE_1}`))).toBe(true);
    expect(exposed.at(-1)).toBe(`access-2|business-2|${FILE_2}`);
    expect(first.closed).toBe(true);
    expect(first.cleared).toBe(false);

    // Lo que PowerSync todavía intente con la base anterior no sale con el token nuevo.
    const [oldConnection] = first.connections;
    const tokensBefore = tokenRequests().length;
    await expect(oldConnection.authenticator.resolveCredentials()).rejects.toThrow();
    await expect(oldConnection.upload({ database: first.powerSync })).rejects.toThrow();
    await expect(oldConnection.upload({ database: first.powerSync })).rejects.toThrow();
    expect(tokenRequests()).toHaveLength(tokensBefore);
    expect(uploads()).toEqual([]);
    expect(complete).not.toHaveBeenCalled();

    // --- De vuelta al negocio 1: la operación sube una vez, con su propio token ---
    await act(() => store.switchBusiness('business-1'));
    await waitFor(() => expect(first.connections).toHaveLength(2));
    expect(exposed.at(-1)).toBe(`access-3|business-1|${FILE_1}`);
    const back = first.connections[1];
    await act(() => back.upload({ database: first.powerSync }));
    await act(() => back.upload({ database: first.powerSync }));
    expect(uploads()).toEqual(['Bearer access-3']);
    expect(api.requestsTo('POST /sync/upload/')[0].body).toEqual({
      operations: [expect.objectContaining({ key: 'cliente-1:1', action: 'deactivate' })],
    });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('una subida que viaja durante el cambio de negocio no se repite con el token nuevo', async () => {
    const files = new Map<string, TestDatabase>();
    const open = (_schema: unknown, filename: string) => {
      const db = files.get(filename) ?? new TestDatabase([BRANDS], filename);
      files.set(filename, db);
      return db.opened();
    };
    const secondBusiness = createGrant([], 2);
    secondBusiness.summary.business = { ...secondBusiness.summary.business, id: 'business-2' };
    let session: SessionStore | undefined;
    let refreshes = 0;
    const { store, api } = await createSignedInStore([], {
      'POST /sync/token/': () => ({ body: TOKEN }),
      'POST /auth/switch/': () => ({ body: secondBusiness }),
      // La primera renovación es la de abrir la app; la siguiente ya es del negocio 2.
      'POST /auth/refresh/': () => ({ body: refreshes++ === 0 ? createGrant() : secondBusiness }),
      'POST /sync/upload/': async () => {
        // Mientras la subida viaja, la persona cambia de negocio y la API cierra
        // la sesión anterior: el token con que salió ya no sirve.
        await session?.switchBusiness('business-2');
        return { status: 401, body: { code: 'not_authenticated', message: 'Sesión cerrada.' } };
      },
    });
    session = store;
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={open}
        resources={[['/brands/', BRANDS]]}
      >
        <Status />
      </SyncProvider>,
      store,
    );
    const first = await waitFor(() => {
      const db = files.get('prueba_business-1_user-1.db');
      expect(db?.connections).toHaveLength(1);
      return db as TestDatabase;
    });
    const complete = first.enqueue(deactivation());

    await act(async () => {
      await expect(first.connections[0].upload({ database: first.powerSync })).rejects.toThrow();
    });

    expect(
      api.requestsTo('POST /sync/upload/').map((request) => request.headers.Authorization),
    ).toEqual(['Bearer access-1']);
    expect(store.getAccessToken()).toBe('access-2');
    expect(complete).not.toHaveBeenCalled();
  });

  it('si no pudo conectarse, reintenta solo', async () => {
    jest.useFakeTimers();
    try {
      const db = new TestDatabase([BRANDS]);
      db.connectError = new Error('Sin red');
      const { store } = await createSignedInStore([], {
        'POST /sync/token/': () => ({ body: TOKEN }),
      });
      await renderWithApp(
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={() => db.opened()}
          resources={[['/brands/', BRANDS]]}
        >
          <Status />
        </SyncProvider>,
        store,
      );
      await waitFor(() => expect(db.connections).toHaveLength(1));
      db.connectError = null;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
      expect(db.connections).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('si la app abrió sin conexión, al volver la red renueva la sesión y aplica sus permisos antes de conectar y subir', async () => {
    jest.useFakeTimers();
    try {
      const db = new TestDatabase([BRANDS]);
      const storage = createMemoryStorage('refresh-0');
      let online = true;
      const api = createFakeApi({
        'POST /auth/refresh/': () => ({ body: createGrant(['catalogo.marca.ver'], 2) }),
        'POST /sync/token/': () => ({ body: TOKEN }),
        'GET /catalogs/': () => ({ body: {} }),
      });
      const doFetch: typeof fetch = (input, init) =>
        online ? api.fetch(input, init) : Promise.reject(new TypeError('Network request failed'));
      // Una apertura con red guarda el token y el resumen; la siguiente es sin red.
      await new SessionStore({
        baseUrl: TEST_API_URL,
        identity: createFakeIdentity(),
        storage,
        fetch: doFetch,
      }).restore();
      api.requests.length = 0;
      online = false;
      const store = new SessionStore({
        baseUrl: TEST_API_URL,
        identity: createFakeIdentity(),
        storage,
        fetch: doFetch,
      });
      await store.restore();
      expect(store.getAccessToken()).toBeNull();

      await renderWithApp(
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={() => db.opened()}
          resources={[['/brands/', BRANDS]]}
        >
          <Status />
        </SyncProvider>,
        store,
      );
      await screen.findByText('sin conexión');
      expect(db.connections).toHaveLength(0);

      online = true;
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });

      expect(db.connections).toHaveLength(1);
      const order = api.requests.map((request) => `${request.method} ${request.path}`);
      expect(order.indexOf('POST /auth/refresh/')).toBeGreaterThanOrEqual(0);
      expect(order.indexOf('POST /auth/refresh/')).toBeLessThan(order.indexOf('POST /sync/token/'));
      expect(store.getState()).toMatchObject({ summary: { permissions: ['catalogo.marca.ver'] } });
    } finally {
      jest.useRealTimers();
    }
  });
});
