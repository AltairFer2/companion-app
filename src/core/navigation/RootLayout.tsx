import '../../../global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Slot } from 'expo-router';
import type { ReactNode } from 'react';
import { useEffect, useMemo } from 'react';

import { ApiError } from '@/core/api';
import type { SessionState, SessionStore } from '@/core/auth';
import { SessionProvider, useSession } from '@/core/auth';
import type { UnitStorage } from '@/core/catalogs';
import { UnitStorageContext } from '@/core/catalogs';
import type { SaleModeStorage } from '@/core/settings';
import { ProfileThemeProvider, SaleModeProvider, SaveThemeToProfile } from '@/core/settings';
import { ToastProvider } from '@/ui';

/** Tiempo en que una lista se considera fresca y no se vuelve a pedir al regresar a ella. */
const STALE_TIME_MS = 30_000;
const MAX_RETRIES = 2;

/** Reintenta fallas de red, pero no una respuesta de la API: repetirla daría lo mismo. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  return !(error instanceof ApiError) && failureCount < MAX_RETRIES;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: STALE_TIME_MS, retry: shouldRetry },
      mutations: { retry: false },
    },
  });
}

/** De quién es lo que guarda el caché: una persona en un negocio. Sin sesión, de nadie. */
function cacheOwner(session: SessionState): string {
  return session.status === 'signedIn'
    ? `${session.summary.business.id}_${session.summary.user.id}`
    : '';
}

/**
 * Un caché por persona y negocio. Al cambiar de negocio o de cuenta, o al cerrar
 * sesión, la app empieza con un caché vacío: ni lo que pidió el anterior ni lo
 * que todavía venía en camino llega a la pantalla del nuevo. El anterior se
 * descarta.
 */
function SessionQueryClient({
  children,
  createClient,
}: {
  children: ReactNode;
  createClient: () => QueryClient;
}) {
  const owner = cacheOwner(useSession());
  const cache = useMemo(() => ({ owner, client: createClient() }), [createClient, owner]);
  useEffect(() => () => cache.client.clear(), [cache]);
  return <QueryClientProvider client={cache.client}>{children}</QueryClientProvider>;
}

export interface AppProvidersProps {
  children: ReactNode;
  /**
   * Las pruebas pasan su propia sesión, cómo crear su caché y dónde guardar las
   * unidades y la forma de vender.
   */
  store?: SessionStore;
  createClient?: () => QueryClient;
  unitStorage?: UnitStorage;
  saleModeStorage?: SaleModeStorage;
}

/**
 * Proveedores que necesita cualquier pantalla: caché de datos, sesión, tema,
 * forma de vender y avisos. El tema va por fuera de todo lo que dibuja algo
 * (también colorea la barra de estado) y por dentro de la sesión, porque se
 * guarda en el perfil.
 */
export function AppProviders({
  children,
  store,
  createClient = createQueryClient,
  unitStorage,
  saleModeStorage,
}: AppProvidersProps) {
  return (
    <SessionProvider store={store}>
      <SessionQueryClient createClient={createClient}>
        <UnitStorageContext.Provider value={unitStorage ?? null}>
          <ProfileThemeProvider>
            <SaleModeProvider storage={saleModeStorage}>
              <ToastProvider>
                <SaveThemeToProfile />
                {children}
              </ToastProvider>
            </SaleModeProvider>
          </ProfileThemeProvider>
        </UnitStorageContext.Provider>
      </SessionQueryClient>
    </SessionProvider>
  );
}

/**
 * Raíz de la app: carga los estilos de Tailwind y monta los proveedores.
 * `app/_layout.tsx` solo lo reexporta.
 */
export function RootLayout() {
  return (
    <AppProviders>
      <Slot />
    </AppProviders>
  );
}
