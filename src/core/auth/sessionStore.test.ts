import type { FakeHandler } from '@/core/testing';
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
      storage.write = async (token) => {
        snapshot();
        await write(token);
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
});
