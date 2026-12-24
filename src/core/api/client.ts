import { NetworkError, toApiError } from './errors';

export const API_PREFIX = '/api/v1';

const HTTP_UNAUTHORIZED = 401;
const HTTP_NO_CONTENT = 204;

/** Con este encabezado la API entrega el token de renovación en una cookie y no en el cuerpo. */
const SESSION_TRANSPORT_HEADER = 'X-Session-Transport';
const COOKIE_TRANSPORT = 'cookie';

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** Llave de idempotencia: reenviar la misma operación no la duplica. */
  idempotencyKey?: string;
  /** `false` en las rutas públicas (intercambio de token, catálogos). */
  authenticated?: boolean;
  /**
   * Navegador, solo en las rutas de sesión: la petición lleva y recibe la cookie
   * del token de renovación. Ninguna otra petición envía ni acepta cookies.
   */
  sessionCookie?: boolean;
  /**
   * Si el token venció, la sesión se renueva y la petición se repite solo si esto
   * sigue siendo cierto. Lo usa lo que pertenece a un negocio (la cola sin
   * conexión): si la sesión cambió de negocio, no se repite con el token nuevo.
   */
  retryIf?: () => boolean;
  /**
   * Token con que sale esta petición, en lugar del de la sesión. Lo usa la sesión
   * mientras termina de abrirse, antes de publicar su token: ni se renueva ni se repite.
   */
  accessToken?: string;
}

/** De dónde saca el cliente el token de Mitsu y cómo lo renueva. Lo implementa la sesión. */
export interface TokenSource {
  getAccessToken(): string | null;
  /** Renueva el token. Devuelve `false` si la sesión ya no se puede recuperar. */
  refresh(): Promise<boolean>;
}

export interface ApiClientOptions {
  baseUrl: string;
  tokens: TokenSource;
  fetch?: typeof fetch;
}

export interface ApiClient {
  /** Dirección de la API, sin diagonal final. De ahí cuelgan también sus imágenes. */
  readonly baseUrl: string;
  get<Result>(path: string, options?: RequestOptions): Promise<Result>;
  post<Result>(path: string, body?: unknown, options?: RequestOptions): Promise<Result>;
  put<Result>(path: string, body?: unknown, options?: RequestOptions): Promise<Result>;
  patch<Result>(path: string, body?: unknown, options?: RequestOptions): Promise<Result>;
  delete<Result = void>(path: string, options?: RequestOptions): Promise<Result>;
  /** Envía un formulario con archivos, por ejemplo una imagen. */
  upload<Result>(path: string, form: FormData, options?: RequestOptions): Promise<Result>;
}

function buildUrl(baseUrl: string, path: string, query?: Record<string, QueryValue>): string {
  const pairs = Object.entries(query ?? {})
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
  const search = pairs.length > 0 ? `?${pairs.join('&')}` : '';
  return `${baseUrl}${API_PREFIX}${path}${search}`;
}

function serialize(body: unknown): string | undefined {
  return body === undefined ? undefined : JSON.stringify(body);
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === HTTP_NO_CONTENT) {
    return undefined;
  }
  const text = await response.text();
  if (!text) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new NetworkError(error);
  }
}

/**
 * Cliente de companion-api. Pone el token de Mitsu, renueva la sesión una vez
 * cuando el token venció y convierte cualquier respuesta de error en `ApiError`.
 */
export function createApiClient({
  baseUrl,
  tokens,
  fetch: doFetch = fetch,
}: ApiClientOptions): ApiClient {
  async function send(method: string, path: string, options: RequestOptions): Promise<Response> {
    const authenticated = options.authenticated ?? true;
    const headers: Record<string, string> = { Accept: 'application/json' };
    // Un formulario lleva su propio tipo de contenido, con el separador que pone la plataforma.
    const isForm = options.body instanceof FormData;
    if (options.body !== undefined && !isForm) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.sessionCookie) {
      headers[SESSION_TRANSPORT_HEADER] = COOKIE_TRANSPORT;
    }
    if (options.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey;
    }
    const token = options.accessToken ?? (authenticated ? tokens.getAccessToken() : null);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    try {
      return await doFetch(buildUrl(baseUrl, path, options.query), {
        method,
        headers,
        credentials: options.sessionCookie ? 'include' : 'omit',
        body: isForm ? (options.body as FormData) : serialize(options.body),
      });
    } catch (error) {
      throw new NetworkError(error);
    }
  }

  async function request<Result>(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<Result> {
    let response = await send(method, path, options);
    const usesSessionToken = (options.authenticated ?? true) && options.accessToken === undefined;
    const canRenew = usesSessionToken && response.status === HTTP_UNAUTHORIZED;
    if (canRenew && (await tokens.refresh()) && (options.retryIf?.() ?? true)) {
      response = await send(method, path, options);
    }
    const body = await readBody(response);
    if (!response.ok) {
      throw toApiError(response.status, body);
    }
    return body as Result;
  }

  return {
    baseUrl,
    get: (path, options) => request('GET', path, options),
    post: (path, body, options) => request('POST', path, { ...options, body }),
    put: (path, body, options) => request('PUT', path, { ...options, body }),
    patch: (path, body, options) => request('PATCH', path, { ...options, body }),
    delete: (path, options) => request('DELETE', path, options),
    upload: (path, form, options) => request('POST', path, { ...options, body: form }),
  };
}
