import type { FakeHandler, MemoryStorage } from '@/core/testing';
import {
  createFakeApi,
  createFakeIdentity,
  createGrant,
  createMemoryStorage,
  createSummary,
  TEST_API_URL,
} from '@/core/testing';

import { SignInCancelledError } from './identity.types';
import { SessionStore } from './sessionStore';
import { StorageError } from './tokenStorage.types';

const STORAGE_FAILED =
  'El almacén seguro de este equipo no pudo guardar ni leer tu sesión. Inicia sesión de nuevo.';

function setup(routes: Record<string, FakeHandler>, storedToken: string | null = null) {
  const api = createFakeApi(routes);
  const identity = createFakeIdentity();
  const storage = createMemoryStorage(storedToken);
  const store = new SessionStore({ baseUrl: TEST_API_URL, identity, storage, fetch: api.fetch });
  return { api, identity, storage, store };
}

const REGISTRATION_REQUIRED = {
  status: 409,
  body: { code: 'registro_requerido', message: 'Registra tu negocio.' },
};

describe('SessionStore', () => {
  describe('al abrir la app', () => {
    it('sin token guardado queda sin sesión y no llama a la API', async () => {
      const { api, store } = setup({});

      expect(store.getState()).toEqual({ status: 'restoring' });
      await store.restore();

      expect(store.getState()).toEqual({ status: 'signedOut' });
      expect(api.requests).toHaveLength(0);
    });

    it('con token guardado recupera la sesión y guarda el token nuevo', async () => {
      const { api, storage, store } = setup(
        { 'POST /auth/refresh/': () => ({ body: createGrant(['catalogo.producto.ver'], 2) }) },
        'refresh-1',
      );

      await store.restore();

      expect(api.requests[0]?.body).toEqual({ refresh_token: 'refresh-1' });
      expect(store.getState()).toMatchObject({
        status: 'signedIn',
        summary: { permissions: ['catalogo.producto.ver'] },
      });
      expect(store.getAccessToken()).toBe('access-2');
      expect(storage.current()).toBe('refresh-2');
    });

    it('si la API ya no reconoce la sesión la cierra y avisa', async () => {
      const { storage, store } = setup(
        {
          'POST /auth/refresh/': () => ({
            status: 401,
            body: { code: 'authentication_failed', message: 'La sesión venció.' },
          }),
        },
        'refresh-1',
      );

      await store.restore();

      expect(store.getState()).toEqual({
        status: 'signedOut',
        notice: 'Tu sesión venció. Inicia sesión de nuevo.',
      });
      expect(storage.current()).toBeNull();
    });

    it('sin red conserva el token guardado para el siguiente intento', async () => {
      const storage = createMemoryStorage('refresh-1');
      const store = new SessionStore({
        baseUrl: TEST_API_URL,
        identity: createFakeIdentity(),
        storage,
        fetch: jest.fn().mockRejectedValue(new TypeError('Failed to fetch')),
      });

      await store.restore();

      expect(store.getState()).toMatchObject({ status: 'signedOut' });
      expect(storage.current()).toBe('refresh-1');
    });
  });

  describe('inicio de sesión con Google', () => {
    it('cambia el token de Google por la sesión de Mitsu', async () => {
      const { api, storage, store } = setup({
        'POST /auth/exchange/': () => ({ body: createGrant(['ventas.venta.crear']) }),
      });
      const listener = jest.fn();
      store.subscribe(listener);

      await store.signInWithGoogle();

      expect(api.requests[0]?.body).toEqual({ id_token: 'google-token', device_credential: '' });
      expect(api.requests[0]?.headers.Authorization).toBeUndefined();
      expect(store.getState()).toMatchObject({ status: 'signedIn' });
      expect(storage.current()).toBe('refresh-1');
      expect(listener).toHaveBeenCalled();
    });

    it('si la persona cierra la ventana de Google no pasa nada', async () => {
      const { api, identity, store } = setup({});
      await store.restore();
      identity.signIn.mockRejectedValue(new SignInCancelledError());

      await expect(store.signInWithGoogle()).resolves.toBeUndefined();

      expect(store.getState()).toEqual({ status: 'signedOut' });
      expect(api.requests).toHaveLength(0);
    });

    it('quien no pertenece a ningún negocio registra el suyo con la misma identidad', async () => {
      const business = { name: 'Papelería Luna', business_type_id: 1, time_zone_id: 1 };
      const { api, store } = setup({
        'POST /auth/exchange/': ({ body }) =>
          (body as { business?: unknown }).business
            ? { body: createGrant(['organizacion.negocio.ver']) }
            : REGISTRATION_REQUIRED,
      });

      await store.signInWithGoogle();
      expect(store.getState()).toEqual({ status: 'registrationRequired' });

      await store.registerBusiness(business);

      expect(api.requests[1]?.body).toEqual({
        id_token: 'google-token',
        device_credential: '',
        business,
      });
      expect(store.getState()).toMatchObject({ status: 'signedIn' });
    });

    it('quien pertenece a varios negocios elige a cuál entrar', async () => {
      const businesses = [
        { id: 'negocio-1', name: 'Papelería Luna' },
        { id: 'negocio-2', name: 'Ferretería Sol' },
      ];
      const { api, store } = setup({
        'POST /auth/exchange/': ({ body }) =>
          (body as { tenant_id?: string }).tenant_id
            ? { body: createGrant() }
            : {
                status: 409,
                body: {
                  code: 'seleccion_de_negocio_requerida',
                  message: 'Elige un negocio.',
                  data: { businesses },
                },
              },
      });

      await store.signInWithGoogle();
      expect(store.getState()).toEqual({ status: 'businessSelectionRequired', businesses });

      await store.selectBusiness('negocio-2');

      expect(api.requests[1]?.body).toMatchObject({ tenant_id: 'negocio-2' });
      expect(store.getState()).toMatchObject({ status: 'signedIn' });
    });

    it('cualquier otro rechazo de la API llega a la pantalla con su mensaje', async () => {
      const { store } = setup({
        'POST /auth/exchange/': () => ({
          status: 403,
          body: { code: 'correo_no_verificado', message: 'Tu correo no está verificado.' },
        }),
      });
      await store.restore();

      await expect(store.signInWithGoogle()).rejects.toThrow('Tu correo no está verificado.');
      expect(store.getState()).toEqual({ status: 'signedOut' });
    });

    it('abandonar el registro cierra la sesión de Google y vuelve al inicio', async () => {
      const { identity, store } = setup({ 'POST /auth/exchange/': () => REGISTRATION_REQUIRED });
      await store.signInWithGoogle();

      await store.cancelPendingSignIn();

      expect(identity.signOut).toHaveBeenCalledTimes(1);
      expect(store.getState()).toEqual({ status: 'signedOut' });
      await expect(
        store.registerBusiness({ name: 'X', business_type_id: 1, time_zone_id: 1 }),
      ).rejects.toThrow('Vuelve a iniciar sesión con Google');
    });
  });

  describe('con la sesión abierta', () => {
    it('varias renovaciones al mismo tiempo comparten una sola petición', async () => {
      let sequence = 1;
      const { api, store } = setup(
        {
          'POST /auth/refresh/': () => {
            sequence += 1;
            return { body: createGrant([], sequence) };
          },
        },
        'refresh-1',
      );
      await store.restore();

      const results = await Promise.all([store.refresh(), store.refresh(), store.refresh()]);

      expect(results).toEqual([true, true, true]);
      expect(api.requestsTo('POST /auth/refresh/')).toHaveLength(2);
      expect(store.getAccessToken()).toBe('access-3');
    });

    it('cerrar sesión avisa a la API, sale de Google y borra el token guardado', async () => {
      const { api, identity, storage, store } = setup(
        {
          'POST /auth/refresh/': () => ({ body: createGrant() }),
          'POST /auth/logout/': () => ({ status: 204 }),
        },
        'refresh-0',
      );
      await store.restore();

      await store.signOut();

      expect(api.requestsTo('POST /auth/logout/')[0]?.headers.Authorization).toBe(
        'Bearer access-1',
      );
      expect(identity.signOut).toHaveBeenCalledTimes(1);
      expect(storage.current()).toBeNull();
      expect(store.getAccessToken()).toBeNull();
      expect(store.getState()).toEqual({ status: 'signedOut' });
    });

    it('cerrar sesión funciona aunque la API no responda', async () => {
      const { storage, store } = setup(
        { 'POST /auth/refresh/': () => ({ body: createGrant() }) },
        'refresh-0',
      );
      await store.restore();

      await store.signOut();

      expect(storage.current()).toBeNull();
      expect(store.getState()).toEqual({ status: 'signedOut' });
    });

    it('cambiar el perfil actualiza el resumen de la sesión', async () => {
      const changed = createSummary();
      changed.user = { ...changed.user, name: 'Ana Torres', theme_id: 2 };
      const { api, store } = setup(
        {
          'POST /auth/refresh/': () => ({ body: createGrant() }),
          'PATCH /auth/me/': () => ({ body: changed }),
        },
        'refresh-0',
      );
      await store.restore();

      await store.updateProfile({ name: 'Ana Torres', theme_id: 2 });

      expect(api.requestsTo('PATCH /auth/me/')[0]?.body).toEqual({
        name: 'Ana Torres',
        theme_id: 2,
      });
      expect(store.getState()).toMatchObject({
        status: 'signedIn',
        summary: { user: { name: 'Ana Torres', theme_id: 2 } },
      });
    });

    it('lo que la sesión cerrada dejó guardado en el equipo queda dicho para la pantalla de acceso', async () => {
      const { store } = setup(
        {
          'POST /auth/refresh/': () => ({ body: createGrant() }),
          'POST /auth/logout/': () => ({ status: 204 }),
        },
        'refresh-0',
      );
      await store.restore();
      const listener = jest.fn();
      store.subscribe(listener);

      // Con la sesión abierta no hay a quién decírselo.
      store.reportKeptChanges(3);
      expect(store.getState()).toMatchObject({ status: 'signedIn' });
      expect(listener).not.toHaveBeenCalled();

      await store.signOut();
      store.reportKeptChanges(3);

      expect(store.getState()).toEqual({ status: 'signedOut', notice: undefined, keptChanges: 3 });
      expect(listener).toHaveBeenCalledTimes(2);
    });

    it('cambiar de negocio abre la sesión del otro sin pasar por Google', async () => {
      const other = createGrant([], 2);
      other.summary.business = { ...other.summary.business, id: 'business-2', name: 'Sol' };
      const { api, identity, storage, store } = setup(
        {
          'POST /auth/refresh/': () => ({ body: createGrant() }),
          'POST /auth/switch/': () => ({ body: other }),
        },
        'refresh-0',
      );
      await store.restore();

      await store.switchBusiness('business-2');

      const [request] = api.requestsTo('POST /auth/switch/');
      expect(request?.body).toEqual({ tenant_id: 'business-2' });
      expect(request?.headers.Authorization).toBe('Bearer access-1');
      expect(identity.signIn).not.toHaveBeenCalled();
      expect(store.getAccessToken()).toBe('access-2');
      expect(storage.current()).toBe(other.refresh_token);
      expect(store.getState()).toMatchObject({
        status: 'signedIn',
        summary: { business: { id: 'business-2' } },
      });
    });

    it('al cambiar de negocio, el token y el resumen cambian en el mismo instante', async () => {
      const other = createGrant([], 2);
      other.summary.business = { ...other.summary.business, id: 'business-2', name: 'Sol' };
      const { storage, store } = setup(
        {
          'POST /auth/refresh/': () => ({ body: createGrant() }),
          'POST /auth/switch/': () => ({ body: other }),
        },
        'refresh-0',
      );
      await store.restore();
      // Lo que se vería mientras la sesión todavía se guarda en el dispositivo.
      const seen: string[] = [];
      const snapshot = () => {
        const state = store.getState();
        const business = state.status === 'signedIn' ? state.summary.business.id : '-';
        seen.push(`${store.getAccessToken()}|${business}`);
      };
      const write = storage.write;
      const setPending = storage.setSignOutPending;
      storage.write = async (token, summary) => {
        snapshot();
        await write(token, summary);
      };
      storage.setSignOutPending = async (pending) => {
        snapshot();
        await setPending(pending);
      };

      await store.switchBusiness('business-2');
      snapshot();

      expect(seen).toEqual(['access-1|business-1', 'access-1|business-1', 'access-2|business-2']);
    });

    it('agregar un negocio lo registra y entra a él', async () => {
      const { api, store } = setup(
        {
          'POST /auth/refresh/': () => ({ body: createGrant() }),
          'POST /auth/switch/': () => ({ body: createGrant([], 2) }),
        },
        'refresh-0',
      );
      await store.restore();
      const business = { name: 'Ferretería', business_type_id: 2, time_zone_id: 1 };

      await store.addBusiness(business);

      expect(api.requestsTo('POST /auth/switch/')[0]?.body).toEqual({ business });
      expect(store.getAccessToken()).toBe('access-2');
    });

    it('si no se pudo cambiar de negocio sigue en el actual', async () => {
      const { store } = setup(
        {
          'POST /auth/refresh/': () => ({ body: createGrant() }),
          'POST /auth/switch/': () => ({
            status: 403,
            body: { code: 'permission_denied', message: 'No tienes acceso a ese negocio.' },
          }),
        },
        'refresh-0',
      );
      await store.restore();

      await expect(store.switchBusiness('business-9')).rejects.toThrow(
        'No tienes acceso a ese negocio.',
      );
    });
  });

  describe('en el navegador, con la sesión en una cookie', () => {
    /** La API del navegador: el token de renovación va en la cookie y vacío en el cuerpo. */
    const cookieGrant = (sequence = 1) => ({ ...createGrant([], sequence), refresh_token: '' });
    const COOKIE_ROUTE = {
      credentials: 'include',
      headers: { 'X-Session-Transport': 'cookie' },
    };

    function setupBrowser(routes: Record<string, FakeHandler>) {
      const api = createFakeApi(routes);
      const identity = createFakeIdentity();
      const storage = createMemoryStorage(null, 'cookie');
      const store = new SessionStore({
        baseUrl: TEST_API_URL,
        identity,
        storage,
        fetch: api.fetch,
      });
      return { api, identity, storage, store };
    }

    it('al abrir intenta recuperar la sesión con la cookie, sin enviar ningún token', async () => {
      const { api, storage, store } = setupBrowser({
        'POST /auth/refresh/': () => ({ body: cookieGrant(2) }),
      });

      await store.restore();

      expect(api.requests[0]).toMatchObject({ ...COOKIE_ROUTE, body: {} });
      expect(api.requests[0]?.headers.Authorization).toBeUndefined();
      expect(store.getState()).toMatchObject({ status: 'signedIn' });
      expect(store.getAccessToken()).toBe('access-2');
      // El token de renovación nunca pasa por la app.
      expect(storage.current()).toBeNull();
    });

    it('si no había sesión queda en el inicio sin avisar que venció', async () => {
      const { store } = setupBrowser({
        'POST /auth/refresh/': () => ({
          status: 401,
          body: { code: 'authentication_failed', message: 'La sesión venció.' },
        }),
      });

      await store.restore();

      expect(store.getState()).toEqual({ status: 'signedOut' });
    });

    it('si la sesión vence a medio uso sí avisa', async () => {
      let alive = true;
      const { store } = setupBrowser({
        'POST /auth/refresh/': () =>
          alive
            ? { body: cookieGrant() }
            : { status: 401, body: { code: 'authentication_failed', message: 'Venció.' } },
      });
      await store.restore();
      alive = false;

      await expect(store.refresh()).resolves.toBe(false);

      expect(store.getState()).toEqual({
        status: 'signedOut',
        notice: 'Tu sesión venció. Inicia sesión de nuevo.',
      });
    });

    it('iniciar sesión pide la cookie y no guarda nada', async () => {
      const { api, storage, store } = setupBrowser({
        'POST /auth/exchange/': () => ({ body: cookieGrant() }),
      });

      await store.signInWithGoogle();

      expect(api.requests[0]).toMatchObject(COOKIE_ROUTE);
      expect(store.getState()).toMatchObject({ status: 'signedIn' });
      expect(storage.current()).toBeNull();
    });

    it('solo las rutas de sesión llevan la cookie', async () => {
      const { api, store } = setupBrowser({
        'POST /auth/refresh/': () => ({ body: cookieGrant() }),
        'GET /products/': () => ({ body: { count: 0, results: [] } }),
      });
      await store.restore();

      await store.api.get('/products/');

      const [request] = api.requestsTo('GET /products/');
      expect(request?.credentials).toBe('omit');
      expect(request?.headers['X-Session-Transport']).toBeUndefined();
      expect(request?.headers.Authorization).toBe('Bearer access-1');
    });

    it('cerrar sesión le pide a la API que retire la cookie', async () => {
      const { api, identity, storage, store } = setupBrowser({
        'POST /auth/refresh/': () => ({ body: cookieGrant() }),
        'POST /auth/logout/': () => ({ status: 204 }),
      });
      await store.restore();

      await store.signOut();

      expect(api.requestsTo('POST /auth/logout/')[0]).toMatchObject(COOKIE_ROUTE);
      expect(identity.signOut).toHaveBeenCalledTimes(1);
      expect(storage.signOutPending()).toBe(false);
      expect(store.getAccessToken()).toBeNull();
      expect(store.getState()).toEqual({ status: 'signedOut' });
    });

    it('si al salir no hay red, la sesión no vuelve sola al abrir la app', async () => {
      let online = false;
      const { api, storage, store } = setupBrowser({
        'POST /auth/refresh/': () => ({ body: cookieGrant() }),
        'POST /auth/logout/': () => {
          if (!online) {
            throw new TypeError('Failed to fetch');
          }
          return { status: 204 };
        },
      });
      online = true;
      await store.restore();
      online = false;

      await store.signOut();

      expect(store.getState()).toEqual({ status: 'signedOut' });
      expect(storage.signOutPending()).toBe(true);

      // La siguiente vez que se abre la app, con red: termina de cerrar y no entra.
      online = true;
      const reopened = new SessionStore({
        baseUrl: TEST_API_URL,
        identity: createFakeIdentity(),
        storage,
        fetch: api.fetch,
      });
      await reopened.restore();

      expect(reopened.getState()).toEqual({ status: 'signedOut' });
      expect(storage.signOutPending()).toBe(false);
      expect(api.requestsTo('POST /auth/refresh/')).toHaveLength(1);
      expect(api.requestsTo('POST /auth/logout/')).toHaveLength(2);
    });
  });

  describe('sin conexión al abrir, en Android (5.6)', () => {
    const NO_NETWORK = () => Promise.reject(new TypeError('Network request failed'));
    const VIEW = ['catalogo.producto.ver'];

    /** Una sesión que ya se abrió con red: el token y su resumen quedan guardados. */
    async function savedSession(routes: Record<string, FakeHandler> = {}) {
      const { storage, store } = setup(
        { 'POST /auth/refresh/': () => ({ body: createGrant(VIEW, 2) }), ...routes },
        'refresh-1',
      );
      await store.restore();
      return { storage, store };
    }

    /** Vuelve a abrir la app con lo guardado y la red que se indique. */
    function reopen(storage: MemoryStorage, doFetch: typeof fetch = NO_NETWORK) {
      return new SessionStore({
        baseUrl: TEST_API_URL,
        identity: createFakeIdentity(),
        storage,
        fetch: doFetch,
      });
    }

    it('entra con el resumen guardado de la sesión, sus permisos y sin token de acceso', async () => {
      const { storage } = await savedSession();
      const store = reopen(storage);

      await store.restore();

      expect(store.getState()).toMatchObject({
        status: 'signedIn',
        summary: {
          session_id: 'session-1',
          user: { id: 'user-1' },
          business: { id: 'business-1' },
          permissions: VIEW,
        },
      });
      expect(store.getAccessToken()).toBeNull();
      expect(storage.current()).toBe('refresh-2');
    });

    it('guarda el token con su resumen, sin el correo de la persona ni el token de acceso', async () => {
      const { storage } = await savedSession();

      expect(storage.savedSession()).toContain('Ana López');
      expect(storage.savedSession()).toContain('refresh-2');
      expect(storage.savedSession()).not.toContain('ana@example.com');
      expect(storage.savedSession()).not.toMatch(/access-/);
    });

    it('con red no usa el resumen guardado: manda lo que diga la API', async () => {
      const { storage } = await savedSession();
      const api = createFakeApi({
        'POST /auth/refresh/': () => ({ body: createGrant(['catalogo.marca.ver'], 3) }),
      });

      const store = reopen(storage, api.fetch);
      await store.restore();

      expect(store.getState()).toMatchObject({ summary: { permissions: ['catalogo.marca.ver'] } });
      expect(store.getAccessToken()).toBe('access-3');
    });

    it('una instalación anterior, con solo el token, sin red queda sin sesión', async () => {
      const store = reopen(createMemoryStorage('refresh-1'));

      await store.restore();

      expect(store.getState()).toMatchObject({ status: 'signedOut' });
    });

    it('una instalación anterior, con solo el token, renueva con red y pasa al formato nuevo', async () => {
      const storage = createMemoryStorage('refresh-1');
      const api = createFakeApi({ 'POST /auth/refresh/': () => ({ body: createGrant(VIEW, 2) }) });

      await reopen(storage, api.fetch).restore();
      expect(api.requests[0]?.body).toEqual({ refresh_token: 'refresh-1' });
      const offline = reopen(storage);
      await offline.restore();

      expect(offline.getState()).toMatchObject({
        status: 'signedIn',
        summary: { permissions: VIEW },
      });
      await expect(storage.read()).resolves.toMatchObject({ refreshToken: 'refresh-2' });
    });

    it('solo un fallo de comunicación abre con el resumen guardado', async () => {
      const { storage } = await savedSession();
      // La API contesta 200 pero sin sesión: no es un fallo de comunicación.
      const api = createFakeApi({ 'POST /auth/refresh/': () => ({ body: {} }) });
      const store = reopen(storage, api.fetch);

      await store.restore();

      expect(store.getState()).toMatchObject({ status: 'signedOut' });
      expect(store.getAccessToken()).toBeNull();
    });

    it('si el almacén seguro no puede guardar la sesión renovada, no la abre ni sin conexión', async () => {
      const { storage } = await savedSession();
      const failing: MemoryStorage = {
        ...storage,
        write: () => Promise.reject(new StorageError(new Error('Keystore no disponible'))),
      };
      const api = createFakeApi({
        'POST /auth/refresh/': () => ({ body: createGrant(['catalogo.marca.ver'], 3) }),
      });

      const store = reopen(failing, api.fetch);
      await store.restore();

      expect(store.getState()).toEqual({ status: 'signedOut', notice: STORAGE_FAILED });
      expect(store.getAccessToken()).toBeNull();
      expect(storage.current()).toBeNull();
      const offline = reopen(storage);
      await offline.restore();
      expect(offline.getState()).toMatchObject({ status: 'signedOut' });
    });

    it('si el almacén seguro no se puede leer, queda sin sesión y avisa', async () => {
      const { storage } = await savedSession();
      const failing: MemoryStorage = {
        ...storage,
        read: () => Promise.reject(new StorageError(new Error('Keystore no disponible'))),
      };
      const store = reopen(failing);

      await store.restore();

      expect(store.getState()).toEqual({ status: 'signedOut', notice: STORAGE_FAILED });
    });

    it('al reconectar renueva la sesión y aplica los permisos vigentes de la API', async () => {
      const { storage } = await savedSession();
      let online = false;
      const api = createFakeApi({
        'POST /auth/refresh/': () => ({ body: createGrant(['catalogo.marca.ver'], 3) }),
      });
      const store = reopen(storage, (input, init) =>
        online ? api.fetch(input, init) : NO_NETWORK(),
      );
      await store.restore();

      await expect(store.renewIfOpenedOffline()).resolves.toBe(false);
      expect(store.getState()).toMatchObject({
        status: 'signedIn',
        summary: { permissions: VIEW },
      });

      online = true;
      await expect(store.renewIfOpenedOffline()).resolves.toBe(true);

      expect(store.getAccessToken()).toBe('access-3');
      expect(store.getState()).toMatchObject({ summary: { permissions: ['catalogo.marca.ver'] } });
      await expect(storage.read()).resolves.toMatchObject({
        refreshToken: 'refresh-3',
        summary: { permissions: ['catalogo.marca.ver'] },
      });
      // Ya renovada, no vuelve a pedir la sesión.
      await expect(store.renewIfOpenedOffline()).resolves.toBe(true);
      expect(api.requestsTo('POST /auth/refresh/')).toHaveLength(1);
    });

    it('si al reconectar la API rechaza la sesión, sale, avisa y borra el resumen', async () => {
      const { storage } = await savedSession();
      let online = false;
      const api = createFakeApi({
        'POST /auth/refresh/': () => ({
          status: 401,
          body: { code: 'authentication_failed', message: 'La sesión se cerró.' },
        }),
      });
      const store = reopen(storage, (input, init) =>
        online ? api.fetch(input, init) : NO_NETWORK(),
      );
      await store.restore();
      online = true;

      await expect(store.renewIfOpenedOffline()).resolves.toBe(false);

      expect(store.getState()).toEqual({
        status: 'signedOut',
        notice: 'Tu sesión venció. Inicia sesión de nuevo.',
      });
      expect(storage.current()).toBeNull();
      expect(storage.savedSession()).toBeNull();
      await reopen(storage).restore();
      expect(storage.savedSession()).toBeNull();
    });

    it('una renovación que responde después de cerrar sesión no la vuelve a abrir', async () => {
      let answer: (() => void) | null = null;
      const { storage } = await savedSession();
      const api = createFakeApi({
        'POST /auth/refresh/': () =>
          new Promise((resolve) => {
            answer = () => resolve({ body: createGrant(['catalogo.marca.ver'], 3) });
          }),
        'POST /auth/logout/': () => ({ status: 204 }),
      });
      const online = reopen(storage, api.fetch);
      const restoring = online.restore();
      while (!answer) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      expect(online.getState()).toEqual({ status: 'restoring' });

      // La sesión se cierra mientras la API todavía no contesta la renovación.
      await online.signOut();
      (answer as () => void)();
      await restoring;

      expect(online.getState()).toEqual({ status: 'signedOut' });
      expect(online.getAccessToken()).toBeNull();
      expect(storage.current()).toBeNull();
      expect(storage.savedSession()).toBeNull();
      const offline = reopen(storage);
      await offline.restore();
      expect(offline.getState()).toMatchObject({ status: 'signedOut' });
    });

    it('al cerrar sesión borra el token y el resumen, aunque no haya red', async () => {
      const { storage } = await savedSession();
      const store = reopen(storage);
      await store.restore();

      await store.signOut();

      expect(store.getState()).toEqual({ status: 'signedOut' });
      expect(storage.current()).toBeNull();
      expect(storage.savedSession()).toBeNull();
      const again = reopen(storage);
      await again.restore();
      expect(again.getState()).toEqual({ status: 'signedOut' });
    });

    it('al cambiar de negocio, sin red se abre el negocio nuevo con sus permisos', async () => {
      const other = createGrant(['ventas.venta.crear'], 3);
      other.summary.business = { ...other.summary.business, id: 'business-2', name: 'Sol' };
      other.summary.session_id = 'session-2';
      const { storage, store } = await savedSession({
        'POST /auth/switch/': () => ({ body: other }),
      });

      await store.switchBusiness('business-2');
      const reopened = reopen(storage);
      await reopened.restore();

      expect(reopened.getState()).toMatchObject({
        status: 'signedIn',
        summary: {
          session_id: 'session-2',
          business: { id: 'business-2' },
          permissions: ['ventas.venta.crear'],
        },
      });
    });

    it('si entra otra persona, sin red nunca se abre con el resumen de la anterior', async () => {
      const next = createGrant(['catalogo.marca.ver'], 4);
      next.summary.user = { ...next.summary.user, id: 'user-2', name: 'Beto Ruiz' };
      next.summary.session_id = 'session-4';
      const { storage, store } = await savedSession({
        'POST /auth/logout/': () => ({ status: 204 }),
        'POST /auth/exchange/': () => ({ body: next }),
      });

      await store.signOut();
      await store.signInWithGoogle();
      const reopened = reopen(storage);
      await reopened.restore();

      expect(reopened.getState()).toMatchObject({
        status: 'signedIn',
        summary: { user: { id: 'user-2' }, permissions: ['catalogo.marca.ver'] },
      });
      expect(storage.savedSession()).not.toContain('Ana López');
    });

    it('en el navegador nunca se abre sin conexión', async () => {
      const storage = createMemoryStorage(null, 'cookie');
      const online = createFakeApi({ 'POST /auth/refresh/': () => ({ body: createGrant(VIEW) }) });
      await reopen(storage, online.fetch).restore();

      const store = reopen(storage);
      await store.restore();

      expect(store.getState()).toMatchObject({ status: 'signedOut' });
      await expect(storage.read()).resolves.toBeNull();
      expect(storage.savedSession()).toBeNull();
    });
  });
});

describe('el dispositivo de este equipo (6.5)', () => {
  const DEVICE = { id: 'device-1', name: 'Caja 1', series: 'A', branch_id: 'branch-1' };
  const ENROLLMENT = { name: 'Caja 1', branchId: 'branch-1', series: 'A' };
  const SAVED = { deviceId: 'device-1', credential: 'secreta-1' };
  const ENROLL = 'POST /devices/';
  const ATTACH = 'POST /auth/device/';
  const REFRESH = 'POST /auth/refresh/';
  const REJECTED = {
    status: 401,
    body: { code: 'authentication_failed', message: 'El dispositivo no existe o fue revocado.' },
  };

  /** Una sesión ya ligada al dispositivo. */
  function linked(sequence: number) {
    const grant = createGrant([], sequence);
    grant.summary.device = DEVICE;
    return grant;
  }

  /** Lo que responde la API al enrolar: la credencial viaja una sola vez. */
  const enrolled = (credential: string) => ({
    status: 201,
    body: { ...DEVICE, platform: 'android', credential },
  });

  it('el escritorio se enrola como Windows, sin cookies', async () => {
    const api = createFakeApi({
      [REFRESH]: () => ({ body: createGrant([], 2) }),
      [ENROLL]: () => enrolled('secreta-1'),
      [ATTACH]: () => ({ body: linked(3) }),
    });
    const store = new SessionStore({
      baseUrl: TEST_API_URL,
      identity: createFakeIdentity(),
      storage: { ...createMemoryStorage('refresh-1'), platform: 'windows' },
      fetch: api.fetch,
    });
    await store.restore();

    await expect(store.enrollDevice(ENROLLMENT)).resolves.toBe(true);

    const [enroll] = api.requestsTo(ENROLL);
    expect(enroll?.body).toMatchObject({ platform: 'windows' });
    expect(enroll?.headers['X-Session-Transport']).toBeUndefined();
  });

  describe('en Android', () => {
    it('al enrolar guarda la credencial en el almacén seguro y liga la sesión', async () => {
      let sequence = 1;
      const { api, storage, store } = setup(
        {
          [REFRESH]: () => {
            sequence += 1;
            return { body: createGrant([], sequence) };
          },
          [ENROLL]: () => enrolled('secreta-1'),
          [ATTACH]: () => ({ body: linked(9) }),
        },
        'refresh-1',
      );
      await store.restore();

      await expect(store.enrollDevice(ENROLLMENT)).resolves.toBe(true);

      const [enroll] = api.requestsTo(ENROLL);
      expect(enroll?.body).toEqual({
        name: 'Caja 1',
        branch_id: 'branch-1',
        series: 'A',
        platform: 'android',
      });
      expect(enroll?.headers['X-Session-Transport']).toBeUndefined();
      expect(storage.savedDevices().get('business-1')).toEqual(SAVED);
      // La sesión se liga con el token recién renovado, no con el anterior.
      const [attach] = api.requestsTo(ATTACH);
      expect(attach?.body).toEqual({ device_id: 'device-1', device_credential: 'secreta-1' });
      expect(attach?.headers.Authorization).toBe('Bearer access-3');
      expect(store.getState()).toMatchObject({ status: 'signedIn', summary: { device: DEVICE } });
      // Ligar cambia el token de renovación: se guarda el que sí sirve.
      expect(store.getAccessToken()).toBe('access-9');
      expect(storage.current()).toBe('refresh-9');
    });

    it('una sesión que llega sin dispositivo se liga al de este equipo antes de abrirse', async () => {
      const { api, storage, store } = setup(
        { [REFRESH]: () => ({ body: createGrant([], 2) }), [ATTACH]: () => ({ body: linked(3) }) },
        'refresh-1',
      );
      await storage.writeDevice('business-1', SAVED);

      await store.restore();

      expect(api.requestsTo(ATTACH)).toHaveLength(1);
      expect(store.getState()).toMatchObject({ status: 'signedIn', summary: { device: DEVICE } });
      expect(storage.current()).toBe('refresh-3');
    });

    it('una sesión que ya llega ligada no se vuelve a ligar', async () => {
      const { api, storage, store } = setup(
        { [REFRESH]: () => ({ body: linked(2) }) },
        'refresh-1',
      );
      await storage.writeDevice('business-1', SAVED);

      await store.restore();

      expect(api.requestsTo(ATTACH)).toHaveLength(0);
      expect(store.getState()).toMatchObject({ summary: { device: DEVICE } });
    });

    it('si el dispositivo se revocó, la sesión abre sin él y no entra en un ciclo de renovaciones', async () => {
      const { api, storage, store } = setup(
        { [REFRESH]: () => ({ body: createGrant([], 2) }), [ATTACH]: () => REJECTED },
        'refresh-1',
      );
      await storage.writeDevice('business-1', SAVED);

      await store.restore();

      expect(store.getState()).toMatchObject({ status: 'signedIn', summary: { device: null } });
      expect(api.requestsTo(ATTACH)).toHaveLength(1);
      expect(api.requestsTo(REFRESH)).toHaveLength(1);
      expect(storage.current()).toBe('refresh-2');
    });

    it('si no hay red al ligar, la sesión abre sin dispositivo', async () => {
      // La ruta no está simulada con respuesta: la petición falla como sin red.
      const failing = createFakeApi({ [REFRESH]: () => ({ body: createGrant([], 2) }) });
      const storage = createMemoryStorage('refresh-1');
      await storage.writeDevice('business-1', SAVED);
      const store = new SessionStore({
        baseUrl: TEST_API_URL,
        identity: createFakeIdentity(),
        storage,
        fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
          String(input).includes('/auth/device/')
            ? Promise.reject(new TypeError('Network request failed'))
            : failing.fetch(input, init)) as typeof fetch,
      });

      await store.restore();

      expect(store.getState()).toMatchObject({ status: 'signedIn', summary: { device: null } });
    });

    it('nunca envía la credencial de un negocio a la sesión de otro', async () => {
      const other = createGrant([], 3);
      other.summary.business = { ...other.summary.business, id: 'business-2', name: 'Sol' };
      other.summary.session_id = 'session-2';
      const { api, storage, store } = setup(
        {
          [REFRESH]: () => ({ body: linked(2) }),
          'POST /auth/switch/': () => ({ body: other }),
          [ATTACH]: () => ({ body: linked(4) }),
        },
        'refresh-1',
      );
      await storage.writeDevice('business-1', SAVED);
      await store.restore();

      await store.switchBusiness('business-2');

      expect(api.requestsTo(ATTACH)).toHaveLength(0);
      expect(store.getState()).toMatchObject({
        summary: { business: { id: 'business-2' }, device: null },
      });
    });

    it('al cambiar de negocio liga la sesión con el dispositivo de ese negocio', async () => {
      const other = createGrant([], 3);
      other.summary.business = { ...other.summary.business, id: 'business-2', name: 'Sol' };
      const otherLinked = { ...other, summary: { ...other.summary, device: DEVICE } };
      const { api, storage, store } = setup(
        {
          [REFRESH]: () => ({ body: linked(2) }),
          'POST /auth/switch/': () => ({ body: other }),
          [ATTACH]: () => ({ body: otherLinked }),
        },
        'refresh-1',
      );
      await storage.writeDevice('business-1', SAVED);
      await storage.writeDevice('business-2', { deviceId: 'device-2', credential: 'secreta-2' });
      await store.restore();

      await store.switchBusiness('business-2');

      expect(api.requestsTo(ATTACH).map((request) => request.body)).toEqual([
        { device_id: 'device-2', device_credential: 'secreta-2' },
      ]);
      expect(api.requestsTo(ATTACH)[0]?.headers.Authorization).toBe('Bearer access-3');
    });

    it('cerrar sesión no borra el dispositivo: quien entre después vende en él', async () => {
      const { storage, store } = setup(
        { [REFRESH]: () => ({ body: linked(2) }), 'POST /auth/logout/': () => ({ status: 204 }) },
        'refresh-1',
      );
      await storage.writeDevice('business-1', SAVED);
      await store.restore();

      await store.signOut();

      expect(storage.current()).toBeNull();
      expect(storage.savedDevices().get('business-1')).toEqual(SAVED);
    });

    it('si la API rechaza enrolar, no guarda nada ni renueva la sesión', async () => {
      const { api, storage, store } = setup(
        {
          [REFRESH]: () => ({ body: createGrant([], 2) }),
          [ENROLL]: () => ({
            status: 403,
            body: { code: 'permission_denied', message: 'No tienes permiso.' },
          }),
        },
        'refresh-1',
      );
      await store.restore();

      await expect(store.enrollDevice(ENROLLMENT)).rejects.toMatchObject({ status: 403 });

      expect(storage.savedDevices().size).toBe(0);
      expect(api.requestsTo(REFRESH)).toHaveLength(1);
    });
  });

  describe('en el navegador', () => {
    const cookieGrant = (grant = createGrant([], 2)) => ({ ...grant, refresh_token: '' });
    const COOKIE_ROUTE = {
      credentials: 'include',
      headers: { 'X-Session-Transport': 'cookie' },
    };

    function setupBrowser(routes: Record<string, FakeHandler>) {
      const api = createFakeApi(routes);
      const storage = createMemoryStorage(null, 'cookie');
      const store = new SessionStore({
        baseUrl: TEST_API_URL,
        identity: createFakeIdentity(),
        storage,
        fetch: api.fetch,
      });
      return { api, storage, store };
    }

    it('enrola pidiendo la cookie y renueva enseguida para ligar la sesión, sin guardar nada', async () => {
      let isEnrolled = false;
      const { api, storage, store } = setupBrowser({
        [REFRESH]: () => ({ body: cookieGrant(isEnrolled ? linked(3) : createGrant([], 2)) }),
        [ENROLL]: () => {
          isEnrolled = true;
          // En modo cookie la API devuelve la credencial vacía.
          return enrolled('');
        },
      });
      await store.restore();

      await expect(store.enrollDevice(ENROLLMENT)).resolves.toBe(true);

      const [enroll] = api.requestsTo(ENROLL);
      expect(enroll).toMatchObject(COOKIE_ROUTE);
      expect(enroll?.body).toEqual({
        name: 'Caja 1',
        branch_id: 'branch-1',
        series: 'A',
        platform: 'web',
      });
      // Lo siguiente que sale es la renovación, también con la cookie.
      const after = api.requests.slice(api.requests.indexOf(enroll as never) + 1);
      expect(after.map((request) => `${request.method} ${request.path}`)).toEqual([REFRESH]);
      expect(after[0]).toMatchObject(COOKIE_ROUTE);
      expect(api.requestsTo(ATTACH)).toHaveLength(0);
      expect(storage.savedDevices().size).toBe(0);
      expect(store.getState()).toMatchObject({ status: 'signedIn', summary: { device: DEVICE } });
    });

    it('aunque la API devolviera la credencial, la página no la guarda ni la reenvía', async () => {
      const { api, storage, store } = setupBrowser({
        [REFRESH]: () => ({ body: cookieGrant() }),
        [ENROLL]: () => enrolled('secreta-1'),
      });
      await store.restore();
      const write = jest.spyOn(storage, 'writeDevice');

      await store.enrollDevice(ENROLLMENT);

      expect(write).not.toHaveBeenCalled();
      expect(storage.savedDevices().size).toBe(0);
      expect(JSON.stringify(api.requests.map((request) => request.body))).not.toContain(
        'secreta-1',
      );
    });

    it('si la renovación llega sin dispositivo, avisa que falta ligar y se puede reintentar', async () => {
      let links = false;
      const { api, store } = setupBrowser({
        [REFRESH]: () => ({ body: cookieGrant(links ? linked(3) : createGrant([], 2)) }),
        [ENROLL]: () => enrolled(''),
      });
      await store.restore();

      await expect(store.enrollDevice(ENROLLMENT)).resolves.toBe(false);
      links = true;
      await expect(store.linkDevice()).resolves.toBe(true);

      // Reintentar no enrola otra vez: solo renueva.
      expect(api.requestsTo(ENROLL)).toHaveLength(1);
      expect(store.getState()).toMatchObject({ summary: { device: DEVICE } });
    });
  });
});
