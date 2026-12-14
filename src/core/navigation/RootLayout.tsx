import '../../../global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Slot } from 'expo-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

import { ApiError } from '@/core/api';
import type { SessionStore } from '@/core/auth';
import { SessionProvider, useSession } from '@/core/auth';
import { ProfileThemeProvider, SaveThemeToProfile } from '@/core/settings';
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

/** Al cerrar sesión o cambiar de negocio no debe quedar en memoria ningún dato del anterior. */
function ClearCacheOnSignOut({ queryClient }: { queryClient: QueryClient }) {
  const { status } = useSession();
  useEffect(() => {
    if (status === 'signedOut') {
      queryClient.clear();
    }
  }, [status, queryClient]);
  return null;
}

export interface AppProvidersProps {
  children: ReactNode;
  /** Las pruebas pasan su propia sesión y su propio caché. */
  store?: SessionStore;
  queryClient?: QueryClient;
}

/**
 * Proveedores que necesita cualquier pantalla: caché de datos, sesión, tema y
 * avisos. El tema va por fuera de todo lo que dibuja algo (también colorea la
 * barra de estado) y por dentro de la sesión, porque se guarda en el perfil.
 */
export function AppProviders({ children, store, queryClient }: AppProvidersProps) {
  const [ownQueryClient] = useState(() => queryClient ?? createQueryClient());
  return (
    <QueryClientProvider client={ownQueryClient}>
      <SessionProvider store={store}>
        <ClearCacheOnSignOut queryClient={ownQueryClient} />
        <ProfileThemeProvider>
          <ToastProvider>
            <SaveThemeToProfile />
            {children}
          </ToastProvider>
        </ProfileThemeProvider>
      </SessionProvider>
    </QueryClientProvider>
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
