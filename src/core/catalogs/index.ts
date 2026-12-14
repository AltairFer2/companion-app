import { useQuery } from '@tanstack/react-query';

import type { CatalogRow, Catalogs } from '@/core/api';
import { useApi } from '@/core/auth';

export const CATALOGS_QUERY_KEY = ['catalogs'] as const;

/**
 * Catálogos fijos de la API (unidades, tipos de impuesto, giros…). Son
 * públicos y no cambian mientras la app está abierta: se piden una sola vez.
 */
export function useCatalogs() {
  const api = useApi();
  return useQuery({
    queryKey: CATALOGS_QUERY_KEY,
    queryFn: () => api.get<Catalogs>('/catalogs/', { authenticated: false }),
    staleTime: Infinity,
    gcTime: Infinity,
  });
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
