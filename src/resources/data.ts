import type { NetworkMode } from '@tanstack/react-query';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';

import type { ImportReport, Page } from '@/core/api';
import { useApi } from '@/core/auth';
import { catalogOptions, useCatalogs } from '@/core/catalogs';
import type { LocalFile } from '@/core/media';
import { fileForm } from '@/core/media';
import type { LocalTable } from '@/core/sync';
import {
  deactivateRow,
  newId,
  readPage,
  readRow,
  readVersion,
  saveRow,
  useLocalSource,
  useSyncStatus,
  waitForNewerVersion,
} from '@/core/sync';

import type { ImportOverrides } from './importCorrections';
import { useDebounced } from './useDebounced';
import type {
  FieldOption,
  FormPreviewConfig,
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

type Filters = Readonly<Record<string, string>>;

/** De dónde sale lo que se lee de un recurso: de la base del dispositivo o de la API. */
type Origin = 'device' | 'api';

/**
 * Llaves de caché de un recurso. Todo cuelga de su ruta para invalidarlo de un
 * golpe. El origen va al final de lo que se lee: lo que entregó la API nunca se
 * muestra como si fuera lo que guarda el dispositivo, ni al revés.
 */
export const resourceKeys = {
  /** Todo lo de todos los recursos: lo que se refresca cuando cambia la base local. */
  root: ['resource'] as const,
  all: (path: string) => ['resource', path] as const,
  list: (path: string, page: number, search: string, filters: Filters, origin: Origin) =>
    ['resource', path, 'list', page, search, filters, origin] as const,
  detail: (path: string, id: string, origin: Origin) =>
    ['resource', path, 'detail', id, origin] as const,
  options: (path: string, query: Filters | undefined, origin: Origin) =>
    ['resource', path, 'options', query ?? {}, origin] as const,
  document: (path: string, id: string, key: string) =>
    ['resource', path, 'document', id, key] as const,
  summary: (path: string, query: Readonly<Record<string, string>>) =>
    ['resource', path, 'summary', query] as const,
  related: (path: string, query: Readonly<Record<string, string>>) =>
    ['resource', path, 'related', query] as const,
  suggest: (path: string, query: Readonly<Record<string, string>>) =>
    ['resource', path, 'suggest', query] as const,
};

/**
 * Sin red, React Query deja en pausa lo que pide a la API. Lo que vive en el
 * dispositivo no la necesita: se lee y se guarda siempre.
 */
function networkModeFor(source: unknown): NetworkMode {
  return source ? 'always' : 'online';
}

/** Un filtro sin columna local no se puede aplicar en el dispositivo. */
function filtersOnDevice(local: LocalTable, filters: Filters = {}): boolean {
  return Object.keys(filters).every((field) => field in local.fields);
}

/**
 * De dónde sale ahora un recurso. El que vive en el dispositivo se lee y se
 * guarda ahí. El que el dispositivo guarda solo en parte (`partial`) se pide a
 * la API mientras hay conexión; sin ella queda lo que guarda el dispositivo.
 */
function useResourceSource(path: string, filters?: Filters) {
  const local = useLocalSource(path);
  const connected = useSyncStatus()?.connected ?? false;
  const fromApi = local?.local.partial && (connected || !filtersOnDevice(local.local, filters));
  const source = fromApi ? null : local;
  const origin: Origin = source ? 'device' : 'api';
  return { source, origin };
}

/**
 * Lo que la API entrega de un recurso parcial incluye lo que el dispositivo no
 * debe conservar: al dejar la pantalla no se queda en el caché.
 */
function withoutCache(local: LocalTable | undefined): { gcTime?: number } {
  return local?.partial ? { gcTime: 0 } : {};
}

/**
 * Los campos que se ven y se capturan ahora de un recurso que el dispositivo
 * guarda solo en parte: sin conexión, los que guarda. Con `null`, todos.
 */
export function useDeviceFields(config: ResourceConfig<any>): ReadonlySet<string> | null {
  const local = useResourceSource(config.path).source?.local;
  return useMemo(() => (local?.partial ? new Set(Object.keys(local.fields)) : null), [local]);
}

const SEED_PAGE_SIZE = 1;

/**
 * Ver `LocalTable.seededOnList`. La respuesta no se usa: lo que la API dé de
 * alta baja por sincronización. Va fuera de las llaves del recurso para no
 * repetirse cada vez que cambia la base local.
 */
function useSeedOnList(path: string, local: LocalTable | undefined): void {
  const api = useApi();
  const connected = useSyncStatus()?.connected ?? false;
  useQuery({
    queryKey: ['seed-on-list', path],
    queryFn: () => api.get<Page<ResourceRow>>(path, { query: { page_size: SEED_PAGE_SIZE } }),
    enabled: connected && local?.seededOnList === true,
    staleTime: Infinity,
  });
}

/**
 * Una página de registros activos, con búsqueda y filtros. Un recurso que vive
 * en el dispositivo se lee de la base local: funciona sin conexión.
 */
export function useResourceList<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
  page: number,
  search: string,
  filters: Readonly<Record<string, string>> = {},
) {
  const api = useApi();
  const { source, origin } = useResourceSource(config.path, filters);
  useSeedOnList(config.path, source?.local);
  return useQuery({
    queryKey: resourceKeys.list(config.path, page, search, filters, origin),
    queryFn: () =>
      source
        ? readPage<Row>(source.database, source.local, {
            page,
            pageSize: PAGE_SIZE,
            search,
            filters,
          })
        : api.get<Page<Row>>(config.path, {
            query: { ...filters, page, page_size: PAGE_SIZE, search },
          }),
    // Al cambiar de origen la página anterior no se arrastra: la de la API trae
    // lo que el dispositivo no guarda.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey.at(-1) === origin ? previous : undefined,
    networkMode: networkModeFor(source),
    ...withoutCache(config.local),
  });
}

/**
 * Un registro por su id. Con `id` indefinido no pide nada (registro nuevo). Si
 * todavía no bajó al dispositivo, se pide a la API.
 */
export function useResourceRow<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
  id: string | undefined,
) {
  const api = useApi();
  const { source, origin } = useResourceSource(config.path);
  return useQuery({
    queryKey: resourceKeys.detail(config.path, id ?? '', origin),
    queryFn: async () => {
      const local = source ? await readRow<Row>(source.database, source.local, id ?? '') : null;
      return local ?? api.get<Row>(`${config.path}${id}/`);
    },
    enabled: id !== undefined,
    networkMode: networkModeFor(source),
    ...withoutCache(config.local),
  });
}

export interface SaveInput {
  /** Registro que se edita. Sin él, se crea uno nuevo. */
  id?: string;
  body: Record<string, unknown>;
}

/**
 * Crea o actualiza un registro y refresca todo lo que dependa del recurso. Un
 * recurso que vive en el dispositivo se guarda ahí y se sube cuando hay conexión.
 */
export function useSaveResource<Row extends ResourceRow>(config: ResourceConfig<Row>) {
  const api = useApi();
  const { source } = useResourceSource(config.path);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: SaveInput): Promise<Row> => {
      if (source) {
        const savedId = await saveRow(source.database, source.local, { id, body });
        const saved = await readRow<Row>(source.database, source.local, savedId);
        return saved ?? ({ ...body, id: savedId } as unknown as Row);
      }
      return id === undefined
        ? api.post<Row>(config.path, body)
        : api.patch<Row>(`${config.path}${id}/`, body);
    },
    networkMode: networkModeFor(source),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resourceKeys.all(config.path) }),
  });
}

/** Inactiva un registro. En la app nada se borra. */
export function useDeactivateResource<Row extends ResourceRow>(config: ResourceConfig<Row>) {
  const api = useApi();
  const { source } = useResourceSource(config.path);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      source
        ? deactivateRow(source.database, source.local, id)
        : api.delete(`${config.path}${id}/`),
    networkMode: networkModeFor(source),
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

/**
 * Cuánto se espera a que baje al dispositivo lo que una operación cambió en la
 * API. Suele tardar uno o dos segundos; pasado el tope, se avisa y no se espera más.
 */
export const ACTION_REFLECT_WAIT = { timeoutMs: 8000, intervalMs: 250 };

/**
 * Una operación del detalle siempre va a la API. Si el registro se está leyendo
 * del dispositivo, la pantalla sigue a la vista sin conexión: la operación no
 * se puede ejecutar y hay que decirlo.
 */
export function useActionsOffline(config: ResourceConfig<any>): boolean {
  const { source } = useResourceSource(config.path);
  const connected = useSyncStatus()?.connected ?? false;
  return source !== null && !connected;
}

/**
 * Un recurso de registro único (`ResourceConfig.single`) no se guarda en el
 * dispositivo: sin conexión no se puede ver, guardar ni previsualizar.
 */
export function useSingleOffline(config: ResourceConfig<any>): boolean {
  const status = useSyncStatus();
  return config.single === true && status?.connected === false;
}

/**
 * Ejecuta una operación sobre un registro (`POST {path}{id}/{key}/`, o el alta que
 * declare en `creates`) y refresca el recurso. Si el registro se lee del
 * dispositivo, espera a que baje ya cambiado, o a que baje lo creado: devuelve
 * `false` si la API lo hizo pero todavía no se ve aquí.
 */
export function useResourceAction<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
  action: ResourceActionConfig<Row>,
) {
  const api = useApi();
  const { source } = useResourceSource(config.path);
  const queryClient = useQueryClient();
  // Nace con la ventana y no cambia al reintentar: si la respuesta se perdió, la
  // API reconoce la misma operación y no la hace dos veces.
  const createdId = useRef<string | null>(null);
  return useMutation({
    mutationFn: async ({ id, body }: ActionInput): Promise<boolean> => {
      if (action.creates) {
        if (!source) {
          throw new Error(`«${action.key}» necesita el recurso en el dispositivo.`);
        }
        const { path, table, body: creationBody } = action.creates;
        createdId.current ??= await newId(source.database);
        const newRecordId = createdId.current;
        await api.post<unknown>(
          path,
          { ...creationBody(id), ...body, id: newRecordId },
          { idempotencyKey: newRecordId },
        );
        return waitForNewerVersion(
          source.database,
          { table },
          newRecordId,
          null,
          ACTION_REFLECT_WAIT,
        );
      }
      const known = source ? await readVersion(source.database, source.local, id) : null;
      await api.post<unknown>(`${config.path}${id}/${action.key}/`, body);
      return source
        ? waitForNewerVersion(source.database, source.local, id, known, ACTION_REFLECT_WAIT)
        : true;
    },
    // Con el registro en el dispositivo no se deja en pausa: sin red falla y se dice.
    networkMode: networkModeFor(source),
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

/** Pide cómo queda lo capturado en un formulario. No guarda nada. */
export function useFormPreview(preview: FormPreviewConfig) {
  const api = useApi();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<DocumentBody>(preview.path, body),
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
  /** El catálogo no se ha podido descargar y no hay conexión para pedirlo. */
  needsConnection?: boolean;
}

/** Opciones de un campo de selección, de un catálogo fijo o de otro recurso. */
export function useFieldOptions(source: OptionsSource): FieldOptions {
  const api = useApi();
  const catalogs = useCatalogs();
  const offline = useSyncStatus()?.connected === false;
  const path = source.kind === 'resource' ? source.path : '';
  const filters = source.kind === 'resource' ? source.query : undefined;
  const { source: local, origin } = useResourceSource(path, filters);
  const partial = useLocalSource(path)?.local;
  const rows = useQuery({
    queryKey: resourceKeys.options(path, filters, origin),
    queryFn: () =>
      local
        ? readPage<NamedRow>(local.database, local.local, {
            page: 1,
            pageSize: OPTIONS_PAGE_SIZE,
            filters,
          })
        : api.get<Page<NamedRow>>(path, { query: { ...filters, page_size: OPTIONS_PAGE_SIZE } }),
    enabled: source.kind === 'resource',
    networkMode: networkModeFor(local),
    ...withoutCache(partial),
  });

  if (source.kind === 'static') {
    return { options: [...source.options], loading: false };
  }
  if (source.kind === 'catalog') {
    const excluded = source.exclude ?? [];
    return {
      needsConnection: catalogs.data?.[source.name] === undefined && offline,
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
