import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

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
import { expectToastOnTop } from '@/ui/testing/toast';

import type { OpenDatabase } from './database.types';
import { SyncProvider, useLocalSource, useSyncStatus } from './SyncProvider';
import { TestDatabase } from './testDatabase';
import type { LocalTable } from './types';
import { pendingSaves } from './upload';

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
    async function renderOwned(routes: Record<string, FakeHandler> = {}) {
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
        ...routes,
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

    /** La renovación de abrir la app pasa; la siguiente ya no: la sesión venció o se revocó. */
    function expiresAfterOpening(): FakeHandler {
      let renewals = 0;
      return () =>
        renewals++ === 0
          ? { body: createGrant() }
          : { status: 401, body: { code: 'not_authenticated', message: 'Sesión cerrada.' } };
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

    it('al cerrar sesión sin pendientes borra la base', async () => {
      const { opened, store } = await renderOwned();
      await act(() => store.signOut());
      const db = opened.get('prueba_business-1_user-1.db');
      await waitFor(() => expect(db?.cleared).toBe(true));
      expect(opened.size).toBe(1);
      expect(store.getState()).toEqual({ status: 'signedOut', notice: undefined });
    });

    it('al cerrar sesión con cambios sin subir cierra la base sin vaciarla y deja dicho cuántos quedaron', async () => {
      const { opened, store } = await renderOwned();
      const db = opened.get('prueba_business-1_user-1.db') as TestDatabase;
      // Un guardado con dos filas cuenta como un cambio.
      db.enqueue([...deactivation(), ...deactivation()]);
      db.enqueue(deactivation());
      await act(() => store.signOut());
      await waitFor(() => expect(db.closed).toBe(true));
      expect(db.cleared).toBe(false);
      expect(await pendingSaves(db.powerSync)).toBe(2);
      await waitFor(() =>
        expect(store.getState()).toMatchObject({ status: 'signedOut', keptChanges: 2 }),
      );
      // En claro no hay aviso pasajero: lo dice la pantalla de acceso.
      expect(screen.queryByText(t('sync.keptOnSignOut', { count: 2 }))).toBeNull();
    });

    it('si la sesión vence o se revoca con cambios sin subir, la base también se conserva', async () => {
      const { opened, store } = await renderOwned({ 'POST /auth/refresh/': expiresAfterOpening() });
      const db = opened.get('prueba_business-1_user-1.db') as TestDatabase;
      db.enqueue(deactivation());
      await act(async () => {
        await store.refresh();
      });
      await waitFor(() => expect(db.closed).toBe(true));
      expect(db.cleared).toBe(false);
      await waitFor(() =>
        expect(store.getState()).toEqual({
          status: 'signedOut',
          notice: t('auth.sessionExpired'),
          keptChanges: 1,
        }),
      );
    });

    it('si la sesión vence sin pendientes, la base se vacía como al salir', async () => {
      const { opened, store } = await renderOwned({ 'POST /auth/refresh/': expiresAfterOpening() });
      const db = opened.get('prueba_business-1_user-1.db') as TestDatabase;
      await act(async () => {
        await store.refresh();
      });
      await waitFor(() => expect(db.cleared).toBe(true));
      expect(store.getState()).toEqual({ status: 'signedOut', notice: t('auth.sessionExpired') });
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

  describe('volver a entrar mientras la sesión anterior todavía suelta su base', () => {
    const FILE = 'prueba_business-1_user-1.db';
    const OTHER_FILE = 'prueba_business-2_user-1.db';

    /** Como `ProtectedLayout`: sin sesión, `SyncProvider` se desmonta. */
    function Protected({ open, children }: { open: OpenDatabase; children: ReactNode }) {
      return useSessionSummary() ? (
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={open}
          resources={[['/brands/', BRANDS]]}
        >
          {children}
        </SyncProvider>
      ) : null;
    }

    /** Deja correr lo que ya no espera a nadie: aquí nada depende de un plazo. */
    async function settle() {
      for (let turn = 0; turn < 5; turn += 1) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      }
    }

    /** La misma persona en otro de sus negocios. */
    function grantIn(businessId: string, sequence: number) {
      const grant = createGrant([], sequence);
      grant.summary.business = { ...grant.summary.business, id: businessId };
      return grant;
    }

    interface Opening {
      filename: string;
      db: TestDatabase;
      /** Cómo estaba, al abrir, la instancia anterior del mismo archivo. */
      previous?: { cleared: boolean; closed: boolean };
    }

    interface Scenario {
      /** La sesión que entrega cada nueva entrada, en orden. */
      grants?: ReturnType<typeof createGrant>[];
      /** Prepara cada instancia recién creada; `index` cuenta todas las aperturas. */
      onOpen?: (db: TestDatabase, index: number) => void;
      /** Con esto las bases se sueltan como cifradas. */
      remove?: () => Promise<void>;
      upload?: FakeHandler;
    }

    const filenames = (opened: readonly Opening[]) => opened.map((item) => item.filename);

    /**
     * La app con la sesión de siempre abierta. Cada apertura es una instancia nueva
     * sobre el archivo de su nombre, como `PowerSyncDatabase`. `delivered` dice, en
     * orden, qué aperturas llegaron a las pantallas.
     */
    async function openApp({ grants = [], onOpen, remove, upload }: Scenario = {}) {
      const opened: Opening[] = [];
      const delivered: number[] = [];
      const open: OpenDatabase = (_schema, filename) => {
        const previous = opened.filter((item) => item.filename === filename).at(-1)?.db;
        const db = new TestDatabase([BRANDS], filename, previous);
        onOpen?.(db, opened.length);
        opened.push({
          filename,
          db,
          previous: previous && { cleared: previous.cleared, closed: previous.closed },
        });
        return db.opened(remove);
      };
      function Delivered() {
        const database = useLocalSource('/brands/')?.database as unknown;
        const index = opened.findIndex((item) => item.db === database);
        if (index >= 0 && delivered.at(-1) !== index) {
          delivered.push(index);
        }
        return null;
      }
      const sessions = [...grants];
      const routes: Record<string, FakeHandler> = {
        'POST /sync/token/': () => ({ body: TOKEN }),
        'POST /auth/logout/': () => ({ status: 204 }),
        'POST /auth/exchange/': () => ({ body: sessions.shift() }),
        'POST /auth/switch/': (request) => ({
          body: grantIn((request.body as { tenant_id: string }).tenant_id, 9),
        }),
        ...(upload ? { 'POST /sync/upload/': upload } : {}),
      };
      const tree = (
        <Protected open={open}>
          <Status />
          <Delivered />
        </Protected>
      );
      const { store, api } = await createSignedInStore([], routes);
      const view = await renderWithApp(tree, store);
      await screen.findByText('sin conexión');
      /**
       * Como cuando Android recrea la actividad sin reiniciar el JavaScript: se
       * desmonta el árbol y se monta otro, con otro almacén de sesión que recupera
       * la sesión de siempre. La función que abre las bases es la misma.
       */
      const recreate = async () => {
        await view.unmount();
        const next = await createSignedInStore([], routes);
        await renderWithApp(tree, next.store);
        return next.store;
      };
      return { opened, delivered, store, api, recreate };
    }

    /**
     * La sesión de siempre con un envío viajando, y cerrada así: la limpieza de su
     * base queda esperando. `reply` decide cómo termina el envío al soltarlo.
     */
    async function signedOutWhileUploading(reply: 'accepted' | 'failed', scenario: Scenario = {}) {
      let releaseUpload = () => undefined as void;
      const held = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      const app = await openApp({
        grants: [createGrant([], 2)],
        ...scenario,
        upload: async () => {
          await held;
          if (reply === 'failed') {
            throw new TypeError('Network request failed');
          }
          return { body: { results: [{ key: 'cliente-1:1', id: BRAND_ID, status: 'accepted' }] } };
        },
      });
      const first = app.opened[0].db;
      await waitFor(() => expect(first.connections).toHaveLength(1));
      first.seed('ope_marca', { id: BRAND_ID, nombre: 'Norma', id_estatus_fk: 1, version: 3 });
      first.enqueue(deactivation());
      // El SDK no regresa de `disconnect()` mientras un envío viaja.
      const uploaded = first.holdDisconnect();
      await act(async () => {
        void first.runUpload().then(uploaded);
      });
      await waitFor(() => expect(app.api.requestsTo('POST /sync/upload/')).toHaveLength(1));

      await act(() => app.store.signOut());
      await settle();
      // La limpieza de la sesión cerrada sigue esperando a su envío.
      expect(first.cleared).toBe(false);
      expect(first.closed).toBe(false);
      return { ...app, first, releaseUpload };
    }

    it('si el envío anterior falló, su cambio sigue pendiente: la base se cierra sin vaciarse y la misma cuenta la abre con él', async () => {
      const { opened, first, store, releaseUpload } = await signedOutWhileUploading('failed');

      await act(() => store.signInWithGoogle());
      await settle();
      // Mientras la anterior no termina de soltarse, no hay otra instancia.
      expect(filenames(opened)).toEqual([FILE]);
      expect(screen.queryByText('sin conexión')).toBeNull();

      releaseUpload();
      expect(await screen.findByText('sin conexión')).toBeTruthy();
      expect(filenames(opened)).toEqual([FILE, FILE]);
      expect(opened[1].previous).toEqual({ cleared: false, closed: true });
      expect(first.cleared).toBe(false);
      const second = opened[1].db;
      expect(await second.getAll('SELECT id FROM "ope_marca"')).toEqual([{ id: BRAND_ID }]);
      expect(await pendingSaves(second.powerSync)).toBe(1);
    });

    it.each(['accepted'] as const)(
      'la misma cuenta no abre su base hasta que la anterior terminó de vaciarse, y lo que guarda después se conserva (envío anterior: %s)',
      async (reply) => {
        const { opened, first, store, api, releaseUpload } = await signedOutWhileUploading(reply);

        await act(() => store.signInWithGoogle());
        await settle();
        expect(store.getState().status).toBe('signedIn');
        // Con la limpieza pendiente no hay otra instancia ni base entregada.
        expect(filenames(opened)).toEqual([FILE]);
        expect(screen.queryByText('sin conexión')).toBeNull();
        expect(first.cleared).toBe(false);

        releaseUpload();
        expect(await screen.findByText('sin conexión')).toBeTruthy();
        expect(filenames(opened)).toEqual([FILE, FILE]);
        // La instancia nueva se abrió con la anterior ya vacía y cerrada.
        expect(opened[1].previous).toEqual({ cleared: true, closed: true });

        const second = opened[1].db;
        second.seed('ope_marca', { id: 'marca-2', nombre: 'Nueva', id_estatus_fk: 1, version: 1 });
        second.enqueue(deactivation());
        await settle();
        expect(await second.getAll('SELECT id FROM "ope_marca"')).toEqual([{ id: 'marca-2' }]);
        expect(await pendingSaves(second.powerSync)).toBe(1);
        expect(second.cleared).toBe(false);
        expect(second.closed).toBe(false);
        // El envío anterior no se repite ni arrastra lo de la sesión nueva.
        expect(api.requestsTo('POST /sync/upload/')).toHaveLength(1);
      },
    );

    it('otra base no espera: quien entra a otro negocio abre la suya de inmediato', async () => {
      const { opened, first, store, releaseUpload } = await signedOutWhileUploading('accepted', {
        grants: [grantIn('business-2', 2)],
      });

      await act(() => store.signInWithGoogle());
      expect(await screen.findByText('sin conexión')).toBeTruthy();
      expect(filenames(opened)).toEqual([FILE, OTHER_FILE]);
      expect(first.cleared).toBe(false);

      releaseUpload();
      await waitFor(() => expect(first.cleared).toBe(true));
      expect(opened[1].db.cleared).toBe(false);
    });

    it('con dos liberaciones seguidas del mismo archivo, la apertura siguiente espera a la última', async () => {
      let releaseSecond = () => undefined as void;
      const { opened, delivered, first, store, releaseUpload } = await signedOutWhileUploading(
        'accepted',
        {
          grants: [createGrant([], 2), createGrant([], 3)],
          onOpen: (db, index) => {
            if (index === 1) {
              releaseSecond = db.holdDisconnect();
            }
          },
        },
      );
      // Entra y sale otra vez sin que la primera liberación haya terminado.
      await act(() => store.signInWithGoogle());
      await settle();
      await act(() => store.signOut());
      await settle();
      expect(filenames(opened)).toEqual([FILE]);

      // Termina la primera. La apertura que esperaba abre sin que nadie la reciba,
      // y su propia liberación queda pendiente.
      releaseUpload();
      await waitFor(() => expect(first.cleared).toBe(true));
      await waitFor(() => expect(filenames(opened)).toEqual([FILE, FILE]));
      await settle();
      expect(opened[1].db.cleared).toBe(false);

      await act(() => store.signInWithGoogle());
      await settle();
      expect(filenames(opened)).toEqual([FILE, FILE]);
      expect(screen.queryByText('sin conexión')).toBeNull();

      releaseSecond();
      expect(await screen.findByText('sin conexión')).toBeTruthy();
      expect(filenames(opened)).toEqual([FILE, FILE, FILE]);
      expect(opened[2].previous).toEqual({ cleared: true, closed: true });
      expect(delivered).toEqual([0, 2]);
    });

    it('si cambia de negocio durante la espera, la apertura que esperaba no entrega su base y la suelta', async () => {
      let closeAbandoned = () => undefined as void;
      const { opened, delivered, store, releaseUpload } = await signedOutWhileUploading('failed', {
        onOpen: (db, index) => {
          if (index === 2) {
            // Como en el SDK, cerrar tarda: aquí, hasta que la prueba lo suelta.
            const closing = new Promise<void>((resolve) => {
              closeAbandoned = resolve;
            });
            const close = db.close.bind(db);
            jest.spyOn(db, 'close').mockImplementation(async () => {
              await closing;
              await close();
            });
          }
        },
      });
      await act(() => store.signInWithGoogle());
      await settle();
      expect(filenames(opened)).toEqual([FILE]);

      // Se va a otro negocio, que abre de inmediato, y vuelve: todo durante la espera.
      await act(() => store.switchBusiness('business-2'));
      expect(await screen.findByText('sin conexión')).toBeTruthy();
      expect(filenames(opened)).toEqual([FILE, OTHER_FILE]);
      await act(() => store.switchBusiness('business-1'));
      await settle();
      expect(filenames(opened)).toEqual([FILE, OTHER_FILE]);

      // La apertura que esperaba abre tarde: nadie la recibe y se suelta.
      releaseUpload();
      await waitFor(() => expect(filenames(opened)).toEqual([FILE, OTHER_FILE, FILE]));
      await settle();
      const abandoned = opened[2].db;
      expect(delivered).toEqual([0, 1]);
      expect(screen.queryByText('sin conexión')).toBeNull();
      expect(abandoned.close).toHaveBeenCalledTimes(1);
      expect(abandoned.connections).toHaveLength(0);

      // La base de la sesión vigente se abre con esa ya cerrada.
      closeAbandoned();
      expect(await screen.findByText('sin conexión')).toBeTruthy();
      expect(filenames(opened)).toEqual([FILE, OTHER_FILE, FILE, FILE]);
      expect(opened[3].previous).toEqual({ cleared: false, closed: true });
      expect(delivered).toEqual([0, 1, 3]);
    });

    describe('si la base anterior no terminó de soltarse, su archivo queda bloqueado', () => {
      const grants = () => [createGrant([], 2), createGrant([], 3), grantIn('business-2', 4)];

      /** Ni esta entrada ni la siguiente abren el archivo; la de otro negocio abre el suyo. */
      async function expectBlocked(store: SessionStore, opened: readonly Opening[]) {
        expect(await screen.findByText(t('sync.openFailed'))).toBeTruthy();
        expect(filenames(opened)).toEqual([FILE]);

        await act(() => store.signOut());
        expect(screen.queryByText(t('sync.openFailed'))).toBeNull();
        await act(() => store.signInWithGoogle());
        expect(await screen.findByText(t('sync.openFailed'))).toBeTruthy();
        expect(filenames(opened)).toEqual([FILE]);

        await act(() => store.signOut());
        await act(() => store.signInWithGoogle());
        expect(await screen.findByText('sin conexión')).toBeTruthy();
        expect(filenames(opened)).toEqual([FILE, OTHER_FILE]);
      }

      it('no se pudo borrar el archivo: no se abre otra vez, tampoco al reintentar, y otro negocio sí abre', async () => {
        const remove = jest.fn(async () => {
          throw new Error('disco');
        });
        const { opened, store } = await openApp({ grants: grants(), remove });
        await act(() => store.signOut());
        await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));

        await act(() => store.signInWithGoogle());
        await expectBlocked(store, opened);
        expect(remove).toHaveBeenCalledTimes(1);
      });

      it('el vaciado falla después de esperar a un envío: quien ya esperaba tampoco la abre, y lo que había se conserva', async () => {
        const { opened, first, store, releaseUpload } = await signedOutWhileUploading('accepted', {
          grants: grants(),
          onOpen: (db, index) => {
            if (index === 0) {
              // Ya desconectada, el vaciado falla: los datos se quedan.
              jest.spyOn(db, 'disconnectAndClear').mockImplementation(async () => {
                await db.disconnect();
                throw new Error('disco');
              });
            }
          },
        });
        await act(() => store.signInWithGoogle());
        await settle();
        expect(filenames(opened)).toEqual([FILE]);
        expect(screen.queryByText(t('sync.openFailed'))).toBeNull();

        releaseUpload();
        await expectBlocked(store, opened);
        expect(await first.getAll('SELECT id FROM "ope_marca"')).toEqual([{ id: BRAND_ID }]);
        expect(first.cleared).toBe(false);
      });
    });

    describe('con otro árbol y otro almacén de sesión, sobre la misma función de apertura', () => {
      it('el segundo árbol espera la liberación pendiente del primero', async () => {
        const { opened, first, store, recreate, releaseUpload } =
          await signedOutWhileUploading('accepted');

        const next = await recreate();
        await settle();
        expect(next).not.toBe(store);
        expect(next.getState().status).toBe('signedIn');
        expect(filenames(opened)).toEqual([FILE]);
        expect(screen.queryByText('sin conexión')).toBeNull();
        expect(first.cleared).toBe(false);

        releaseUpload();
        expect(await screen.findByText('sin conexión')).toBeTruthy();
        expect(filenames(opened)).toEqual([FILE, FILE]);
        expect(opened[1].previous).toEqual({ cleared: true, closed: true });
      });

      it('el segundo árbol respeta el bloqueo que dejó una liberación fallida', async () => {
        const remove = jest.fn(async () => {
          throw new Error('disco');
        });
        const { opened, store, recreate } = await openApp({ remove });
        await act(() => store.signOut());
        await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));

        const next = await recreate();
        expect(next).not.toBe(store);
        expect(await screen.findByText(t('sync.openFailed'))).toBeTruthy();
        expect(next.getState().status).toBe('signedIn');
        expect(filenames(opened)).toEqual([FILE]);
        expect(remove).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('un recurso que guarda sus rechazos', () => {
    const SALES: LocalTable = {
      table: 'ope_venta',
      fields: { expected_total: { column: 'total', type: 'text' } },
      keepsRejections: true,
    };
    const SALE_ID = 'venta-1';
    const KEPT =
      'SELECT registro, carga, codigo, mensaje, datos, estado FROM "local_rechazo_por_atender"';

    function sale(): CrudEntry[] {
      return [
        {
          table: 'ope_venta',
          id: SALE_ID,
          op: UpdateType.PUT,
          opData: { total: '58.00', id_estatus_fk: 1 },
          clientId: 1,
        } as unknown as CrudEntry,
      ];
    }

    function rejectedSale(error: Record<string, unknown>): FakeResponse {
      return {
        body: { results: [{ key: 'cliente-1:1', id: SALE_ID, status: 'rejected', error }] },
      };
    }

    async function renderKept(upload: FakeHandler) {
      const db = new TestDatabase([BRANDS, SALES]);
      const onLocalChange = jest.fn();
      const { store } = await createSignedInStore([], {
        'POST /sync/token/': () => ({ body: TOKEN }),
        'POST /auth/logout/': () => ({ status: 204 }),
        'POST /sync/upload/': upload,
      });
      await renderWithApp(
        <SyncProvider
          dbName="prueba"
          onLocalChange={onLocalChange}
          open={() => db.opened()}
          resources={[
            ['/brands/', BRANDS],
            ['ope_venta', SALES],
          ]}
        >
          <Status />
        </SyncProvider>,
        store,
      );
      await screen.findByText('sin conexión');
      await waitFor(() => expect(db.connections).toHaveLength(1));
      return { db, store, onLocalChange };
    }

    it('anota el rechazo completo antes de dar la transacción por atendida, avisa y pide refrescar', async () => {
      const { db, onLocalChange } = await renderKept(() =>
        rejectedSale({
          code: 'total_distinto',
          message: 'El total cambió.',
          data: { total: '60.00', expected_total: '58.00' },
        }),
      );
      const complete = db.enqueue(sale());
      const finish = complete.getMockImplementation();
      let keptAtComplete: unknown[] = [];
      complete.mockImplementation(async () => {
        keptAtComplete = await db.getAll(KEPT);
        // Sin esto la transacción no sale de la cola y la subida no termina nunca.
        await finish?.();
      });

      await uploadWith(db);

      expect(keptAtComplete).toEqual([
        {
          registro: SALE_ID,
          carga: JSON.stringify({ expected_total: '58.00' }),
          codigo: 'total_distinto',
          mensaje: 'El total cambió.',
          datos: JSON.stringify({ total: '60.00', expected_total: '58.00' }),
          estado: 'pendiente',
        },
      ]);
      expect(complete).toHaveBeenCalledTimes(1);
      expect(await screen.findByText(t('sync.keptRejection'))).toBeTruthy();
      // Arriba: quien vende está en Productos, y abajo taparía la barra del carrito.
      expectToastOnTop();
      // No es un cambio descartado más: no sale el aviso pasajero de los demás recursos.
      expect(screen.queryByText(t('sync.rejected', { message: 'El total cambió.' }))).toBeNull();
      expect(onLocalChange).toHaveBeenCalled();
    });

    it('si no se pudo anotar, la transacción no se da por atendida', async () => {
      const { db } = await renderKept(() =>
        rejectedSale({ code: 'total_distinto', message: 'El total cambió.' }),
      );
      const complete = db.enqueue(sale());
      const execute = db.execute.bind(db);
      jest.spyOn(db, 'execute').mockImplementation(async (sql, params) => {
        if (sql.includes('local_rechazo_por_atender')) {
          throw new Error('disco');
        }
        return execute(sql, params);
      });

      const [connection] = db.connections;
      await act(async () => {
        await expect(connection.upload({ database: db.powerSync })).rejects.toThrow('disco');
      });

      expect(complete).not.toHaveBeenCalled();
      expect(await pendingSaves(db.powerSync)).toBe(1);
    });

    it('el reenvío de lo que ya bajó registrado no deja constancia ni aviso', async () => {
      const { db } = await renderKept(() =>
        rejectedSale({
          code: 'datos_invalidos',
          message: 'Revisa los datos enviados.',
          fields: { id: ['Ya existe.'] },
        }),
      );
      db.seed('ope_venta', { id: SALE_ID, total: '58.00', id_estatus_fk: 1, version: 1 });
      const complete = db.enqueue(sale());

      await uploadWith(db);

      expect(complete).toHaveBeenCalledTimes(1);
      expect(await db.getAll(KEPT)).toEqual([]);
      expect(screen.queryByText(t('sync.keptRejection'))).toBeNull();
      expect(
        screen.queryByText(t('sync.rejected', { message: 'Revisa los datos enviados.' })),
      ).toBeNull();
    });

    it('el rechazo de otro recurso sigue yéndose con su aviso, sin constancia', async () => {
      const { db } = await renderKept(() => rejected('validacion', 'El nombre ya existe.'));
      db.seed('ope_marca', { id: BRAND_ID, nombre: 'Norma', id_estatus_fk: 1, version: 3 });
      db.enqueue(deactivation());

      await uploadWith(db);

      expect(
        await screen.findByText(t('sync.rejected', { message: 'El nombre ya existe.' })),
      ).toBeTruthy();
      expect(await db.getAll(KEPT)).toEqual([]);
    });

    it('al cerrar sesión con la cola vacía pero un rechazo sin atender, la base se conserva', async () => {
      const { db, store } = await renderKept(() =>
        rejectedSale({ code: 'total_distinto', message: 'El total cambió.' }),
      );
      db.enqueue(sale());
      await uploadWith(db);
      expect(await pendingSaves(db.powerSync)).toBe(0);

      await act(() => store.signOut());

      await waitFor(() => expect(db.closed).toBe(true));
      expect(db.cleared).toBe(false);
      await waitFor(() =>
        expect(store.getState()).toMatchObject({ status: 'signedOut', keptChanges: 1 }),
      );
      expect(await db.getAll(KEPT)).toHaveLength(1);
    });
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
