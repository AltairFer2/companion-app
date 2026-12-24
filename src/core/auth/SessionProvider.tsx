import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';

import type { ApiClient, Schemas, SessionSummary } from '@/core/api';
import { getConfig } from '@/core/config';

import { createIdentityProvider } from './identity';
import type { SessionState } from './sessionStore';
import { SessionStore } from './sessionStore';
import { createTokenStorage } from './tokenStorage';

const SessionContext = createContext<SessionStore | null>(null);

function createDefaultStore(): SessionStore {
  const { apiUrl, env } = getConfig();
  return new SessionStore({
    baseUrl: apiUrl,
    identity: createIdentityProvider(),
    storage: createTokenStorage(env),
  });
}

export interface SessionProviderProps {
  children: ReactNode;
  /** Sesión ya construida. Las pruebas pasan la suya; la app usa la de su entorno. */
  store?: SessionStore;
}

/** Entrega la sesión a toda la app y la recupera al abrir. */
export function SessionProvider({ children, store }: SessionProviderProps) {
  const [ownStore] = useState(() => store ?? createDefaultStore());

  useEffect(() => {
    if (ownStore.getState().status === 'restoring') {
      void ownStore.restore();
    }
  }, [ownStore]);

  return <SessionContext.Provider value={ownStore}>{children}</SessionContext.Provider>;
}

/** La sesión, para iniciar, registrar, elegir negocio o salir. */
export function useSessionStore(): SessionStore {
  const store = useContext(SessionContext);
  if (!store) {
    throw new Error('useSessionStore se usa dentro de <SessionProvider>.');
  }
  return store;
}

/** Estado actual de la sesión. La pantalla se vuelve a dibujar cuando cambia. */
export function useSession(): SessionState {
  const store = useSessionStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** Resumen de la sesión abierta (persona, negocio, rol, permisos), o `null` si no hay. */
export function useSessionSummary(): SessionSummary | null {
  const state = useSession();
  return state.status === 'signedIn' ? state.summary : null;
}

/**
 * El dispositivo enrolado al que está ligada la sesión, o `null`. Sin él la API
 * no registra ventas: de él salen la sucursal y la serie de los folios.
 */
export function useSessionDevice(): Schemas['SessionDevice'] | null {
  return useSessionSummary()?.device ?? null;
}

/** Cliente de la API con los tokens de la sesión. */
export function useApi(): ApiClient {
  return useSessionStore().api;
}
