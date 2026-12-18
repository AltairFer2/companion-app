import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { ImportReport, Page } from '@/core/api';
import { useApi } from '@/core/auth';
import { catalogOptions, useCatalogs } from '@/core/catalogs';
import type { LocalFile } from '@/core/media';
import { fileForm } from '@/core/media';

import type { ImportOverrides } from './importCorrections';
import { useDebounced } from './useDebounced';
import type {
  FieldOption,
  FormSuggestConfig,
  OptionsSource,
  RelatedListConfig,
  ResourceActionConfig,
  ResourceConfig,
  ResourceRow,
} from './types';

/** Filas por página en las listas. */
export const PAGE_SIZE = 25;
/** Máximo de opciones que carga un campo de selección ligado a otro recurso. */
const OPTIONS_PAGE_SIZE = 200;

/** Llaves de caché de un recurso. Todo cuelga de su ruta para invalidarlo de un golpe. */
export const resourceKeys = {
  all: (path: string) => ['resource', path] as const,
  list: (path: string, page: number, search: string, filters: Readonly<Record<string, string>>) =>
    ['resource', path, 'list', page, search, filters] as const,
  detail: (path: string, id: string) => ['resource', path, 'detail', id] as const,
  options: (path: string, query?: Readonly<Record<string, string>>) =>
    ['resource', path, 'options', query ?? {}] as const,
  document: (path: string, id: string, key: string) =>
    ['resource', path, 'document', id, key] as const,
  summary: (path: string, query: Readonly<Record<string, string>>) =>
    ['resource', path, 'summary', query] as const,
  related: (path: string, query: Readonly<Record<string, string>>) =>
    ['resource', path, 'related', query] as const,
  suggest: (path: string, query: Readonly<Record<string, string>>) =>
    ['resource', path, 'suggest', query] as const,
};

/** Una página de registros activos, con búsqueda y filtros. */
export function useResourceList<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
  page: number,
  search: string,
  filters: Readonly<Record<string, string>> = {},
) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.list(config.path, page, search, filters),
    queryFn: () =>
      api.get<Page<Row>>(config.path, {
        query: { ...filters, page, page_size: PAGE_SIZE, search },
      }),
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

export interface ImportInput {
  file: LocalFile;
  /** Qué columna trae cada campo. Sin ella, la API las reconoce por su título. */
  mapping?: Record<string, string | null>;
  /** Sin confirmar, la API solo revisa el archivo y no guarda nada. */
  confirm: boolean;
  /** Correcciones por número de fila: `{9: {price: '35'}}`. Una cadena vacía quita el dato. */
  overrides?: ImportOverrides;
}

/** Revisa o importa un archivo (`POST {path}import/`); al guardar, refresca el recurso. */
export function useImportFile<Row extends ResourceRow>(config: ResourceConfig<Row>) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, mapping, confirm, overrides }: ImportInput) => {
      const extra: Record<string, string> = { confirm: String(confirm) };
      if (mapping) {
        extra.mapping = JSON.stringify(mapping);
      }
      if (overrides && Object.keys(overrides).length > 0) {
        extra.overrides = JSON.stringify(overrides);
      }
      return api.upload<ImportReport>(`${config.path}import/`, fileForm(file, extra));
    },
    onSuccess: (report) =>
      report.applied
        ? queryClient.invalidateQueries({ queryKey: resourceKeys.all(config.path) })
        : undefined,
  });
}

export interface ActionInput {
  id: string;
  body: Record<string, unknown>;
}

/** Ejecuta una operación sobre un registro (`POST {path}{id}/{key}/`) y refresca el recurso. */
export function useResourceAction<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
  action: ResourceActionConfig<Row>,
) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: ActionInput) =>
      api.post<unknown>(`${config.path}${id}/${action.key}/`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resourceKeys.all(config.path) }),
  });
}

interface DocumentBody {
  text: string;
}

/** Texto que la API arma de un registro, como su ticket. Solo se pide cuando se va a mostrar. */
export function useResourceDocument(
  config: ResourceConfig<any>,
  id: string,
  documentKey: string | null,
) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.document(config.path, id, documentKey ?? ''),
    queryFn: () => api.get<DocumentBody>(`${config.path}${id}/${documentKey}/`),
    enabled: documentKey !== null,
    // El ticket cambia con cada abono: siempre se pide el vigente.
    staleTime: 0,
  });
}

/** Un resumen que la API calcula de un registro en otra ruta. */
export function useResourceSummary(
  path: string,
  query: Readonly<Record<string, string>>,
  enabled: boolean,
) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.summary(path, query),
    queryFn: () => api.get<Record<string, unknown>>(path, { query }),
    enabled,
    // Cambia con cada venta o abono: siempre se pide el vigente.
    staleTime: 0,
  });
}

/** Registros de otro recurso ligados a uno, como los créditos de un cliente. */
export function useRelatedList(
  related: RelatedListConfig<any>,
  query: Readonly<Record<string, string>>,
  enabled: boolean,
) {
  const api = useApi();
  return useQuery({
    queryKey: resourceKeys.related(related.path, query),
    queryFn: () =>
      api.get<Page<Record<string, unknown>>>(related.path, {
        query: { ...query, page_size: PAGE_SIZE },
      }),
    enabled,
  });
}

/** Espera tras la última tecla antes de pedir sugerencias. */
const SUGGEST_DELAY_MS = 400;
const NO_SUGGESTIONS: Readonly<Record<string, unknown>> = {};

/** Lo que la API sugiere para cada campo con lo capturado hasta ahora. */
export function useFormSuggestions(
  suggest: FormSuggestConfig | undefined,
  values: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const api = useApi();
  const query = suggest?.query(values) ?? null;
  // Se compara como texto: cada vuelta arma un objeto nuevo aunque diga lo mismo.
  const settled = useDebounced(query ? JSON.stringify(query) : '', SUGGEST_DELAY_MS);
  const settledQuery = settled ? (JSON.parse(settled) as Record<string, string>) : {};
  const result = useQuery({
    queryKey: resourceKeys.suggest(suggest?.path ?? '', settledQuery),
    queryFn: () => api.get<unknown>(suggest?.path ?? '', { query: settledQuery }),
    enabled: suggest !== undefined && settled !== '',
    placeholderData: keepPreviousData,
  });
  return suggest && result.data !== undefined ? suggest.fields(result.data) : NO_SUGGESTIONS;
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
  const filters = source.kind === 'resource' ? source.query : undefined;
  const rows = useQuery({
    queryKey: resourceKeys.options(path, filters),
    queryFn: () =>
      api.get<Page<NamedRow>>(path, { query: { ...filters, page_size: OPTIONS_PAGE_SIZE } }),
    enabled: source.kind === 'resource',
  });

  if (source.kind === 'static') {
    return { options: [...source.options], loading: false };
  }
  if (source.kind === 'catalog') {
    const excluded = source.exclude ?? [];
    return {
      options: catalogOptions(catalogs.data, source.name).filter(
        (option) => !excluded.includes(Number(option.value)),
      ),
      loading: catalogs.isPending,
    };
  }
  return {
    options: (rows.data?.results ?? []).map((row) => ({ value: row.id, label: row.name })),
    loading: rows.isPending,
  };
}
