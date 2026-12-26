import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect } from 'react';

import type { CatalogRow, Catalogs } from '@/core/api';
import { useApi } from '@/core/auth';
import { getConfig } from '@/core/config';
import { useSyncStatus } from '@/core/sync';

import { createUnitStorage } from './unitStorage';
import type { UnitStorage } from './unitStorage.types';

export {
  CREDIT_TERM_DEADLINE,
  CREDIT_TERM_PAYMENTS,
  PAYMENT_TYPE_CASH,
  PAYMENT_TYPE_CREDIT,
} from './ids';
export type { UnitStorage } from './unitStorage.types';

export const CATALOGS_QUERY_KEY = ['catalogs'] as const;
const SAVED_UNITS_QUERY_KEY = ['saved-units'] as const;

/** Dónde se guarda la copia de las unidades. Las pruebas pasan la suya; la app usa la de su entorno. */
export const UnitStorageContext = createContext<UnitStorage | null>(null);

let environmentStorage: UnitStorage | undefined;

function useUnitStorage(): UnitStorage {
  const provided = useContext(UnitStorageContext);
  if (provided) {
    return provided;
  }
  environmentStorage ??= createUnitStorage(getConfig().env);
  return environmentStorage;
}

/**
 * Si la descarga falló porque la app abrió sin conexión, se repite cuando la
 * sincronización avisa que la conexión volvió, sin esperar a que la persona
 * cambie de pantalla. Varias pantallas a la vez comparten una sola petición.
 */
function useRetryOnReconnect(): void {
  const queryClient = useQueryClient();
  const connected = useSyncStatus()?.connected ?? false;
  useEffect(() => {
    if (connected) {
      void queryClient.refetchQueries(
        {
          queryKey: CATALOGS_QUERY_KEY,
          exact: true,
          predicate: (query) => query.state.status === 'error',
        },
        { cancelRefetch: false },
      );
    }
  }, [connected, queryClient]);
}

export interface CatalogsResult {
  /**
   * Los catálogos de la API. Mientras no lleguen (o si no hay red), trae solo
   * las unidades guardadas en el dispositivo, si ya hay copia.
   */
  data: Catalogs | undefined;
  /** Estado de la descarga, no de la copia guardada. */
  isPending: boolean;
  isError: boolean;
  error: Error | null;
}

/**
 * Catálogos fijos de la API (unidades, tipos de impuesto, giros…). Son
 * públicos y no cambian mientras la app está abierta: se piden una sola vez.
 *
 * Las unidades se guardan en el dispositivo en cuanto bajan, para nombrarlas y
 * ofrecerlas aunque la app se abra después sin conexión.
 */
export function useCatalogs(): CatalogsResult {
  const api = useApi();
  const storage = useUnitStorage();
  useRetryOnReconnect();
  const downloaded = useQuery({
    queryKey: CATALOGS_QUERY_KEY,
    queryFn: async () => {
      const catalogs = await api.get<Catalogs>('/catalogs/', { authenticated: false });
      if (catalogs.units) {
        void storage.write(catalogs.units);
      }
      return catalogs;
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const saved = useQuery({
    queryKey: SAVED_UNITS_QUERY_KEY,
    queryFn: () => storage.read(),
    // La copia vive en el dispositivo: se lee con o sin red.
    networkMode: 'always',
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return {
    data: downloaded.data ?? (saved.data ? { units: saved.data } : undefined),
    isPending: downloaded.isPending,
    isError: downloaded.isError,
    error: downloaded.error,
  };
}

/** Opciones de un catálogo para un `Select`. */
export function catalogOptions(
  catalogs: Catalogs | undefined,
  name: string,
): { value: number; label: string }[] {
  return (catalogs?.[name] ?? []).map((row) => ({ value: row.id, label: row.name }));
}

/** Fila de un catálogo por su id, para mostrar su nombre en una lista. */
export function catalogRow(
  catalogs: Catalogs | undefined,
  name: string,
  id: number | null | undefined,
): CatalogRow | undefined {
  return catalogs?.[name]?.find((row) => row.id === id);
}
