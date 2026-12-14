import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { Page } from '@/core/api';
import { useApi } from '@/core/auth';
import { catalogOptions, useCatalogs } from '@/core/catalogs';

import type { FieldOption, OptionsSource, ResourceConfig, ResourceRow } from './types';

/** Filas por página en las listas. */
export const PAGE_SIZE = 25;
/** Máximo de opciones que carga un campo de selección ligado a otro recurso. */
const OPTIONS_PAGE_SIZE = 200;

/** Llaves de caché de un recurso. Todo cuelga de su ruta para invalidarlo de un golpe. */
export const resourceKeys = {
  all: (path: string) => ['resource', path] as const,
  list: (path: string, page: number, search: string) =>
    ['resource', path, 'list', page, search] as const,
  detail: (path: string, id: string) => ['resource', path, 'detail', id] as const,
  options: (path: string) => ['resource', path, 'options'] as const,
};

/** Una página de registros activos, con búsqueda. */
export function useResourceList<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
  page: number,
  search: string,
) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.list(config.path, page, search),
    queryFn: () =>
      api.get<Page<Row>>(config.path, { query: { page, page_size: PAGE_SIZE, search } }),
    placeholderData: keepPreviousData,
  });
}

/** Un registro por su id. Con `id` indefinido no pide nada (registro nuevo). */
export function useResourceRow<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
  id: string | undefined,
) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.detail(config.path, id ?? ''),
    queryFn: () => api.get<Row>(`${config.path}${id}/`),
    enabled: id !== undefined,
  });
}

export interface SaveInput {
  /** Registro que se edita. Sin él, se crea uno nuevo. */
  id?: string;
  body: Record<string, unknown>;
}

/** Crea o actualiza un registro y refresca todo lo que dependa del recurso. */
export function useSaveResource<Row extends ResourceRow>(config: ResourceConfig<Row>) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: SaveInput) =>
      id === undefined
        ? api.post<Row>(config.path, body)
        : api.patch<Row>(`${config.path}${id}/`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resourceKeys.all(config.path) }),
  });
}

/** Inactiva un registro. En la app nada se borra. */
export function useDeactivateResource<Row extends ResourceRow>(config: ResourceConfig<Row>) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`${config.path}${id}/`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resourceKeys.all(config.path) }),
  });
}

interface NamedRow {
  id: string;
  name: string;
}

export interface FieldOptions {
  options: FieldOption[];
  loading: boolean;
}

/** Opciones de un campo de selección, de un catálogo fijo o de otro recurso. */
export function useFieldOptions(source: OptionsSource): FieldOptions {
  const api = useApi();
  const catalogs = useCatalogs();
  const path = source.kind === 'resource' ? source.path : '';
  const rows = useQuery({
    queryKey: resourceKeys.options(path),
    queryFn: () => api.get<Page<NamedRow>>(path, { query: { page_size: OPTIONS_PAGE_SIZE } }),
    enabled: source.kind === 'resource',
  });

  if (source.kind === 'catalog') {
    return { options: catalogOptions(catalogs.data, source.name), loading: catalogs.isPending };
  }
  return {
    options: (rows.data?.results ?? []).map((row) => ({ value: row.id, label: row.name })),
    loading: rows.isPending,
  };
}
