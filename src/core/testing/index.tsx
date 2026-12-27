/**
 * Apoyos para las pruebas: una API simulada y una sesión ya abierta, para
 * probar pantallas contra el contrato sin levantar el servidor.
 */
import { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import type { CatalogRow, SessionGrant, SessionSummary } from '@/core/api';
import type { IdentityProvider, SessionTransport, TokenStorage } from '@/core/auth';
import { SessionStore } from '@/core/auth';
import type { SavedDevice } from '@/core/auth/tokenStorage.types';
import { parseSession, serializeSession } from '@/core/auth/tokenStorage.types';
import type { UnitStorage } from '@/core/catalogs';
import { AppProviders } from '@/core/navigation';
import type { SaleMode, SaleModeStorage } from '@/core/settings';

export const TEST_API_URL = 'http://api.test';

export interface FakeRequest {
  method: string;
  /** Ruta sin el prefijo `/api/v1`: `/products/`. */
  path: string;
  query: Record<string, string>;
  /** El cuerpo ya leído: el JSON, o el formulario tal cual si se envió un archivo. */
  body: unknown;
  headers: Record<string, string>;
  /** `include` solo en las rutas de sesión del navegador; en lo demás, `omit`. */
  credentials: RequestCredentials | undefined;
}

export interface FakeResponse {
  status?: number;
  body?: unknown;
}

export type FakeHandler = (request: FakeRequest) => FakeResponse | Promise<FakeResponse>;

export interface FakeApi {
  fetch: typeof fetch;
  /** Todas las peticiones recibidas, en orden. */
  requests: FakeRequest[];
  /** Peticiones a una ruta: `requestsTo('POST /products/')`. */
  requestsTo(route: string): FakeRequest[];
}

function readFakeBody(body: RequestInit['body']): unknown {
  if (typeof body === 'string') {
    return JSON.parse(body) as unknown;
  }
  return body instanceof FormData ? body : undefined;
}

/**
 * API simulada. Cada ruta se declara como `'MÉTODO /ruta/'`; una petición a una
 * ruta no declarada responde 404, para que la prueba falle con claridad.
 */
export function createFakeApi(routes: Record<string, FakeHandler>): FakeApi {
  const requests: FakeRequest[] = [];
  const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const request: FakeRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
      query: Object.fromEntries(url.searchParams),
      body: readFakeBody(init?.body),
      headers: (init?.headers ?? {}) as Record<string, string>,
      credentials: init?.credentials,
    };
    requests.push(request);
    const handler = routes[`${request.method} ${request.path}`];
    const { status = 200, body } = handler
      ? await handler(request)
      : { status: 404, body: { code: 'no_encontrado', message: 'Ruta no simulada.' } };
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  return {
    fetch: fakeFetch as typeof fetch,
    requests,
    requestsTo: (route) =>
      requests.filter((request) => `${request.method} ${request.path}` === route),
  };
}

export function createSummary(permissions: readonly string[] = []): SessionSummary {
  return {
    user: {
      id: 'user-1',
      name: 'Ana López',
      email: 'ana@example.com',
      photo_url: null,
      cover_url: null,
      icon: null,
      theme_id: 1,
    },
    business: {
      id: 'business-1',
      name: 'Papelería Luna',
      business_type_id: 1,
      time_zone_id: 1,
      logo_url: null,
    },
    role: { id: 'role-1', name: 'Administrador' },
    is_owner: false,
    permissions: [...permissions],
    all_branches: true,
    branches: [],
    device: null,
    session_id: 'session-1',
    businesses: [
      { id: 'business-1', name: 'Papelería Luna' },
      { id: 'business-2', name: 'Papelería Sol' },
    ],
  };
}

export function createGrant(permissions: readonly string[] = [], sequence = 1): SessionGrant {
  return {
    access_token: `access-${sequence}`,
    expires_in: 900,
    refresh_token: `refresh-${sequence}`,
    summary: createSummary(permissions),
  };
}

export interface MemoryStorage extends TokenStorage {
  /** El token de renovación guardado en este momento. */
  current(): string | null;
  /** La sesión guardada tal como quedó, para revisar qué se guarda de la persona. */
  savedSession(): string | null;
  /** Si quedó marcado un cierre de sesión por terminar. */
  signOutPending(): boolean;
  /** Los dispositivos guardados, por negocio. */
  savedDevices(): ReadonlyMap<string, SavedDevice>;
}

/** Entorno del almacén en memoria. */
const MEMORY_ENV = 'test';

/**
 * Almacén en memoria. Con `body` guarda el token y el resumen juntos, como en
 * Android; un token inicial sin resumen equivale a una instalación anterior a
 * la 5.6. Con `cookie` se comporta como el del navegador: nunca guarda nada de
 * la sesión, porque viaja en una cookie que la app no ve.
 */
export function createMemoryStorage(
  initial: string | null = null,
  transport: SessionTransport = 'body',
): MemoryStorage {
  let legacyToken = initial;
  let session: string | null = null;
  let pending = false;
  const devices = new Map<string, SavedDevice>();
  const keepsToken = transport === 'body';
  const saved = () => parseSession(MEMORY_ENV, session);
  return {
    transport,
    platform: keepsToken ? 'android' : 'web',
    current: () => saved()?.refreshToken ?? legacyToken,
    savedSession: () => session,
    signOutPending: () => pending,
    read: () =>
      Promise.resolve(
        saved() ?? (legacyToken ? { refreshToken: legacyToken, summary: null } : null),
      ),
    write: (refreshToken, summary) => {
      if (keepsToken) {
        session = serializeSession(MEMORY_ENV, refreshToken, summary);
        legacyToken = null;
      }
      return Promise.resolve();
    },
    clear: () => {
      legacyToken = null;
      session = null;
      return Promise.resolve();
    },
    isSignOutPending: () => Promise.resolve(pending),
    setSignOutPending: (isPending) => {
      pending = isPending;
      return Promise.resolve();
    },
    savedDevices: () => devices,
    readDevice: (businessId) => Promise.resolve(devices.get(businessId) ?? null),
    writeDevice: (businessId, device) => {
      if (keepsToken) {
        devices.set(businessId, device);
      }
      return Promise.resolve();
    },
  };
}

export function createFakeIdentity(idToken = 'google-token'): jest.Mocked<IdentityProvider> {
  return {
    signIn: jest.fn().mockResolvedValue(idToken),
    signOut: jest.fn().mockResolvedValue(undefined),
  };
}

/** Sesión abierta con los permisos indicados, sobre una API simulada. */
export async function createSignedInStore(
  permissions: readonly string[],
  routes: Record<string, FakeHandler> = {},
): Promise<{ store: SessionStore; api: FakeApi }> {
  const api = createFakeApi({
    'POST /auth/refresh/': () => ({ body: createGrant(permissions) }),
    'GET /catalogs/': () => ({ body: {} }),
    ...routes,
  });
  const store = new SessionStore({
    baseUrl: TEST_API_URL,
    identity: createFakeIdentity(),
    storage: createMemoryStorage('refresh-0'),
    fetch: api.fetch,
  });
  await store.restore();
  return { store, api };
}

export interface MemoryUnitStorage extends UnitStorage {
  /** Las unidades guardadas en este momento. */
  current(): CatalogRow[] | null;
}

/** Copia de las unidades en memoria. Con unidades iniciales equivale a un equipo que ya las bajó. */
export function createMemoryUnitStorage(initial: CatalogRow[] | null = null): MemoryUnitStorage {
  let units = initial;
  return {
    current: () => units,
    read: () => Promise.resolve(units),
    write: (next) => {
      units = [...next];
      return Promise.resolve();
    },
  };
}

export interface MemorySaleModeStorage extends SaleModeStorage {
  /** La forma de vender guardada en este momento. */
  current(): SaleMode | null;
}

/** La forma de vender en memoria. Con una inicial equivale a un equipo que ya la eligió. */
export function createMemorySaleModeStorage(
  initial: SaleMode | null = null,
): MemorySaleModeStorage {
  let mode = initial;
  return {
    current: () => mode,
    read: () => Promise.resolve(mode),
    write: (next) => {
      mode = next;
      return Promise.resolve();
    },
  };
}

/** Caché de las pruebas: sin reintentos, para que un error se vea al primer intento. */
function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

/**
 * Dibuja una pantalla con los proveedores de la app y una sesión dada. Sin
 * `unitStorage`, el equipo empieza sin copia de las unidades; sin
 * `saleModeStorage`, vende de la forma completa.
 */
export function renderWithApp(
  ui: ReactElement,
  store: SessionStore,
  unitStorage: UnitStorage = createMemoryUnitStorage(),
  saleModeStorage: SaleModeStorage = createMemorySaleModeStorage(),
) {
  return render(
    <AppProviders
      createClient={createTestQueryClient}
      saleModeStorage={saleModeStorage}
      store={store}
      unitStorage={unitStorage}
    >
      {ui}
    </AppProviders>,
  );
}
