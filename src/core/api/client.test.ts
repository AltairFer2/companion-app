import { createFakeApi, TEST_API_URL } from '@/core/testing';

import type { TokenSource } from './client';
import { createApiClient } from './client';
import { ApiError, errorMessage, fieldMessages, NetworkError } from './errors';

function tokenSource(overrides: Partial<TokenSource> = {}): jest.Mocked<TokenSource> {
  return {
    getAccessToken: jest.fn(() => 'access-1'),
    refresh: jest.fn().mockResolvedValue(false),
    ...overrides,
  } as jest.Mocked<TokenSource>;
}

describe('createApiClient', () => {
  it('arma la URL con el prefijo y la consulta, sin los valores vacíos', async () => {
    const api = createFakeApi({ 'GET /products/': () => ({ body: { count: 0, results: [] } }) });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });

    await client.get('/products/', {
      query: { page: 2, search: 'cuaderno azul', category: undefined, parent: null, sku: '' },
    });

    expect(api.requests[0]).toMatchObject({
      method: 'GET',
      path: '/products/',
      query: { page: '2', search: 'cuaderno azul' },
    });
  });

  it('envía el token de Mitsu, el cuerpo en JSON y la llave de idempotencia', async () => {
    const api = createFakeApi({ 'POST /sales/': ({ body }) => ({ status: 201, body }) });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });

    const created = await client.post('/sales/', { notes: 'x' }, { idempotencyKey: 'llave-1' });

    expect(created).toEqual({ notes: 'x' });
    expect(api.requests[0]?.headers).toMatchObject({
      Authorization: 'Bearer access-1',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'llave-1',
    });
  });

  it('con un token propio lo envía en lugar del de la sesión, y no renueva ni repite', async () => {
    const api = createFakeApi({
      'POST /auth/device/': () => ({
        status: 401,
        body: { code: 'authentication_failed', message: 'Credencial inválida.' },
      }),
    });
    const tokens = tokenSource();
    const client = createApiClient({ baseUrl: TEST_API_URL, tokens, fetch: api.fetch });

    await expect(
      client.post('/auth/device/', {}, { accessToken: 'recien-llegado' }),
    ).rejects.toMatchObject({ status: 401 });

    expect(api.requests.map((request) => request.headers.Authorization)).toEqual([
      'Bearer recien-llegado',
    ]);
    expect(tokens.getAccessToken).not.toHaveBeenCalled();
    expect(tokens.refresh).not.toHaveBeenCalled();
  });

  it('no envía el token en una ruta pública', async () => {
    const api = createFakeApi({ 'GET /catalogs/': () => ({ body: {} }) });
    const tokens = tokenSource();
    const client = createApiClient({ baseUrl: TEST_API_URL, tokens, fetch: api.fetch });

    await client.get('/catalogs/', { authenticated: false });

    expect(api.requests[0]?.headers.Authorization).toBeUndefined();
    expect(tokens.getAccessToken).not.toHaveBeenCalled();
  });

  it('renueva la sesión una vez cuando el token venció y repite la petición', async () => {
    let token = 'vencido';
    const api = createFakeApi({
      'GET /products/': ({ headers }) =>
        headers.Authorization === 'Bearer nuevo'
          ? { body: { ok: true } }
          : { status: 401, body: { code: 'not_authenticated', message: 'Venció.' } },
    });
    const tokens = tokenSource({
      getAccessToken: jest.fn(() => token),
      refresh: jest.fn(async () => {
        token = 'nuevo';
        return true;
      }),
    });
    const client = createApiClient({ baseUrl: TEST_API_URL, tokens, fetch: api.fetch });

    await expect(client.get('/products/')).resolves.toEqual({ ok: true });

    expect(tokens.refresh).toHaveBeenCalledTimes(1);
    expect(api.requests).toHaveLength(2);
  });

  it('tras renovar no repite la petición si `retryIf` dejó de cumplirse', async () => {
    let token = 'negocio-1';
    const api = createFakeApi({
      'POST /sync/upload/': () => ({
        status: 401,
        body: { code: 'not_authenticated', message: 'Sesión cerrada.' },
      }),
    });
    const tokens = tokenSource({
      getAccessToken: jest.fn(() => token),
      refresh: jest.fn(async () => {
        token = 'negocio-2';
        return true;
      }),
    });
    const client = createApiClient({ baseUrl: TEST_API_URL, tokens, fetch: api.fetch });

    await expect(
      client.post('/sync/upload/', {}, { retryIf: () => token === 'negocio-1' }),
    ).rejects.toMatchObject({ status: 401 });

    expect(api.requests.map((request) => request.headers.Authorization)).toEqual([
      'Bearer negocio-1',
    ]);
  });

  it('si la sesión no se puede renovar entrega el error de la API sin repetir', async () => {
    const api = createFakeApi({
      'GET /products/': () => ({
        status: 401,
        body: { code: 'not_authenticated', message: 'Inicia sesión.' },
      }),
    });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });

    await expect(client.get('/products/')).rejects.toMatchObject({
      status: 401,
      code: 'not_authenticated',
    });
    expect(api.requests).toHaveLength(1);
  });

  it('una ruta pública que responde 401 no intenta renovar', async () => {
    const api = createFakeApi({
      'POST /auth/exchange/': () => ({
        status: 401,
        body: { code: 'authentication_failed', message: 'Token inválido.' },
      }),
    });
    const tokens = tokenSource();
    const client = createApiClient({ baseUrl: TEST_API_URL, tokens, fetch: api.fetch });

    await expect(client.post('/auth/exchange/', {}, { authenticated: false })).rejects.toThrow(
      'Token inválido.',
    );
    expect(tokens.refresh).not.toHaveBeenCalled();
  });

  it('convierte el cuerpo de error de la API en ApiError con sus campos', async () => {
    const api = createFakeApi({
      'POST /products/': () => ({
        status: 400,
        body: {
          code: 'datos_invalidos',
          message: 'Revisa los datos enviados.',
          fields: { name: ['Este campo es requerido.'], variants: [{ sku: ['Ya existe.'] }] },
        },
      }),
    });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });

    const error = await client.post('/products/', {}).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(errorMessage(error)).toBe('Revisa los datos enviados.');
    expect(fieldMessages(error)).toEqual({ name: 'Este campo es requerido.' });
  });

  it('una respuesta de error sin el formato de la API da un mensaje genérico', async () => {
    const api = createFakeApi({ 'GET /products/': () => ({ status: 500, body: 'boom' }) });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });

    await expect(client.get('/products/')).rejects.toMatchObject({ status: 500, code: 'error' });
  });

  it('una respuesta sin contenido devuelve undefined', async () => {
    const api = createFakeApi({ 'DELETE /products/1/': () => ({ status: 204 }) });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });

    await expect(client.delete('/products/1/')).resolves.toBeUndefined();
  });

  it('una falla de red se entrega como NetworkError con un mensaje para la persona', async () => {
    const failingFetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: failingFetch,
    });

    const error = await client.get('/products/').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NetworkError);
    expect(errorMessage(error)).toContain('No se pudo conectar con el servidor');
  });

  it('no envía ni acepta cookies, salvo en las rutas de sesión que lo piden', async () => {
    const api = createFakeApi({
      'GET /products/': () => ({ body: {} }),
      'POST /auth/refresh/': () => ({ body: {} }),
    });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });

    await client.get('/products/');
    await client.post('/auth/refresh/', {}, { authenticated: false, sessionCookie: true });

    expect(api.requests[0]?.credentials).toBe('omit');
    expect(api.requests[0]?.headers['X-Session-Transport']).toBeUndefined();
    expect(api.requests[1]?.credentials).toBe('include');
    expect(api.requests[1]?.headers['X-Session-Transport']).toBe('cookie');
  });

  it('sube un formulario sin declararlo como JSON', async () => {
    const stored = { id: 'file-1', url: '/api/v1/media/a/b.png', content_type: 'image/png' };
    const api = createFakeApi({ 'POST /files/': () => ({ status: 201, body: stored }) });
    const client = createApiClient({
      baseUrl: TEST_API_URL,
      tokens: tokenSource(),
      fetch: api.fetch,
    });
    const form = new FormData();
    form.append('file', 'contenido');

    await expect(client.upload('/files/', form)).resolves.toEqual(stored);

    const [request] = api.requests;
    expect(request?.body).toBe(form);
    expect(request?.headers['Content-Type']).toBeUndefined();
    expect(request?.headers.Authorization).toBe('Bearer access-1');
  });
});
