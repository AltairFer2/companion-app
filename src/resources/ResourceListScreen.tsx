import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useState } from 'react';

import { errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import { usePermissions } from '@/core/permissions';
import type { DataTablePagination, DataTableRowAction } from '@/ui';
import {
  Button,
  ChipGroup,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  PaginationBar,
  Row,
  Screen,
  SearchField,
  Stack,
  Tile,
  TileGrid,
  useBreakpoint,
  useToast,
} from '@/ui';

import { useTableColumns } from './columns';
import {
  PAGE_SIZE,
  useDeactivateResource,
  useDeviceFields,
  useFieldOptions,
  useResourceList,
} from './data';
import { DeviceOnlyNotice } from './DeviceOnlyNotice';
import type { ListFilterConfig, ResourceConfig, ResourceRow, TileConfig } from './types';
import { useDebounced } from './useDebounced';

/** Espera tras la última tecla antes de buscar, para no pedir una lista por letra. */
const SEARCH_DELAY_MS = 300;

/** Fichas del filtro: tocar la elegida la quita. */
function ListFilter({
  filter,
  value,
  onChange,
}: {
  filter: ListFilterConfig;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const { options } = useFieldOptions(filter.options);
  // En el teléfono las fichas van en un renglón: en varios taparían la lista.
  const singleRow = useBreakpoint() === 'compact';
  if (options.length === 0) {
    return null;
  }
  return (
    <ChipGroup
      label={filter.label}
      onToggle={(picked) => onChange(picked === value ? null : picked)}
      options={options.map((option) => ({ value: String(option.value), label: option.label }))}
      selected={value === null ? [] : [value]}
      singleRow={singleRow}
    />
  );
}

/** Lo que se está viendo de la lista. */
export interface ListView {
  search: string;
  /** Opción elegida del filtro de la lista. */
  filter: string | null;
  page: number;
}

export const INITIAL_LIST_VIEW: ListView = { search: '', filter: null, page: 1 };

/**
 * Tocar un mosaico hace algo distinto de abrirlo, como agregarlo a una venta.
 * El detalle pasa a su propio botón, para quien puede verlo.
 */
export interface ListSelection<Row> {
  /** Lo que anuncia el lector de pantalla: qué pasa al tocarlo. */
  label: (row: Row) => string;
  onSelect: (row: Row) => void;
  /** Cuenta corta en la esquina del mosaico, como cuánto de ese registro ya se eligió. */
  badge?: (row: Row) => string | undefined;
}

interface TilesProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  tiles: TileConfig<Row>;
  rows: readonly Row[];
  loading: boolean;
  emptyTitle: string;
  emptyDescription: string;
  pagination?: DataTablePagination;
  onOpen: (row: Row) => void;
  select?: ListSelection<Row>;
}

/** La lista como mosaicos de caja registradora: nombre, precio y foto o arte generado. */
function Tiles<Row extends ResourceRow>({
  config,
  tiles,
  rows,
  loading,
  emptyTitle,
  emptyDescription,
  pagination,
  onOpen,
  select,
}: TilesProps<Row>) {
  const canOpen = usePermissions()(config.permissions.view);
  const mediaUrl = useMediaUrl();
  if (loading) {
    return <LoadingState />;
  }
  if (rows.length === 0) {
    return <EmptyState description={emptyDescription} title={emptyTitle} />;
  }
  return (
    <Stack gap="sm">
      <TileGrid
        accessibilityLabel={config.title}
        getKey={(row) => row.id ?? config.describe(row)}
        items={rows}
        renderTile={(row) => (
          <Tile
            accessibilityLabel={select?.label(row)}
            badge={select?.badge?.(row)}
            action={
              select && canOpen
                ? {
                    icon: 'information-outline',
                    label: t('resource.viewRow', { name: config.describe(row) }),
                    onPress: () => onOpen(row),
                  }
                : undefined
            }
            colorSeed={tiles.colorSeed(row)}
            icon={tiles.icon(row)}
            imageUrl={mediaUrl(tiles.image(row))}
            onPress={() => (select ? select.onSelect(row) : onOpen(row))}
            detail={tiles.detail?.(row)}
            overline={tiles.overline?.(row)}
            subtitle={tiles.subtitle?.(row)}
            title={config.describe(row)}
          />
        )}
      />
      {pagination ? (
        <PaginationBar disabled={false} framed={false} pagination={pagination} />
      ) : null}
    </Stack>
  );
}

export interface ResourceListScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** Ruta de la lista en la app: `/catalog/products`. */
  basePath: string;
  /** Para conservar lo que se está viendo aunque se salga de la lista. Sin él, vive en la pantalla. */
  view?: ListView;
  onChangeView?: (view: ListView) => void;
  /** Solo en una lista de mosaicos. */
  select?: ListSelection<Row>;
  /** Panel junto a la lista y barra al pie, como en `Screen`. */
  aside?: ReactNode;
  footer?: ReactNode;
}

/**
 * Lista de cualquier recurso: columnas, búsqueda, paginación y acciones según
 * los permisos de la sesión. Muestra solo lo activo.
 */
export function ResourceListScreen<Row extends ResourceRow>({
  config,
  basePath,
  view: keptView,
  onChangeView,
  select,
  aside,
  footer,
}: ResourceListScreenProps<Row>) {
  const router = useRouter();
  const can = usePermissions();
  const { showToast } = useToast();
  const [ownView, setOwnView] = useState(INITIAL_LIST_VIEW);
  const view = keptView ?? ownView;
  const setView = onChangeView ?? setOwnView;
  const { page, filter: filterValue } = view;
  const search = useDebounced(view.search.trim(), SEARCH_DELAY_MS);
  const [rowToDeactivate, setRowToDeactivate] = useState<Row | null>(null);
  const filters: Readonly<Record<string, string>> =
    config.filter && filterValue !== null
      ? (config.filter.query?.(filterValue) ?? { [config.filter.param]: filterValue })
      : {};
  const list = useResourceList(config, page, search, filters);
  const deactivate = useDeactivateResource(config);

  const { create, update, deactivate: deactivatePermission } = config.permissions;
  const canCreate = create !== undefined && can(create);
  const canUpdate = update !== undefined && can(update);
  const canDeactivate = deactivatePermission !== undefined && can(deactivatePermission);

  const deviceFields = useDeviceFields(config);
  // Sin conexión, un recurso que el dispositivo guarda en parte muestra las
  // columnas de lo que guarda: la llave de la columna es el nombre de su campo.
  const columns = useTableColumns(
    deviceFields ? config.columns.filter(({ key }) => deviceFields.has(key)) : config.columns,
    config.icon,
  );

  function rowActions(row: Row): DataTableRowAction[] {
    const id = row.id;
    if (id === undefined) {
      return [];
    }
    const actions: DataTableRowAction[] = [];
    if (canUpdate) {
      actions.push({
        key: 'edit',
        label: t('resource.editRow', { name: config.describe(row) }),
        icon: 'pencil-outline',
        onPress: () => router.push(`${basePath}/${id}/edit`),
      });
    }
    if (canDeactivate) {
      actions.push({
        key: 'deactivate',
        label: t('resource.deactivateRow', { name: config.describe(row) }),
        icon: 'archive-arrow-down-outline',
        variant: 'danger',
        onPress: () => setRowToDeactivate(row),
      });
    }
    return actions;
  }

  function confirmDeactivation() {
    const row = rowToDeactivate;
    if (!row?.id) {
      return;
    }
    deactivate.mutate(row.id, {
      onSuccess: () => {
        showToast({
          message: t('resource.deactivated', { name: config.describe(row) }),
          tone: 'success',
        });
      },
      onError: (error) => showToast({ message: errorMessage(error), tone: 'danger' }),
      onSettled: () => setRowToDeactivate(null),
    });
  }

  const total = list.data?.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pagination: DataTablePagination | undefined =
    pageCount > 1
      ? {
          page,
          pageCount,
          hasPrevious: page > 1,
          hasNext: page < pageCount,
          onPrevious: () => setView({ ...view, page: page - 1 }),
          onNext: () => setView({ ...view, page: page + 1 }),
        }
      : undefined;
  const emptyTitle = t('resource.emptyTitle', { title: config.title.toLowerCase() });
  const emptyDescription = search
    ? t('resource.emptySearch', { search })
    : t('resource.emptyDescription', { title: config.title.toLowerCase() });
  const open = (row: Row) => router.push(`${basePath}/${row.id}`);

  return (
    <Screen
      actions={
        canCreate ? (
          <Row gap="sm" wrap>
            {config.importable ? (
              <Button
                icon="file-upload-outline"
                label={t('resource.import')}
                onPress={() => router.push(`${basePath}/import`)}
                variant="secondary"
              />
            ) : null}
            <Button
              icon="plus"
              label={t('resource.new', { singular: config.singular })}
              onPress={() => router.push(`${basePath}/new`)}
            />
          </Row>
        ) : undefined
      }
      aside={aside}
      footer={footer}
      subtitle={list.data ? t('resource.count', { count: total }) : undefined}
      title={config.title}
    >
      <Stack gap="md">
        {deviceFields ? <DeviceOnlyNotice config={config} fields={deviceFields} /> : null}
        {config.searchPlaceholder ? (
          <SearchField
            accessibilityLabel={config.searchPlaceholder}
            onChangeText={(text) => setView({ ...view, search: text, page: 1 })}
            placeholder={config.searchPlaceholder}
            value={view.search}
          />
        ) : null}
        {config.filter ? (
          <ListFilter
            filter={config.filter}
            onChange={(value) => setView({ ...view, filter: value, page: 1 })}
            value={filterValue}
          />
        ) : null}
        {list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : config.tiles ? (
          <Tiles
            config={config}
            emptyDescription={emptyDescription}
            emptyTitle={emptyTitle}
            loading={list.isPending}
            onOpen={open}
            pagination={pagination}
            rows={list.data?.results ?? []}
            select={select}
            tiles={config.tiles}
          />
        ) : (
          <DataTable
            accessibilityLabel={config.title}
            columns={columns}
            emptyDescription={emptyDescription}
            emptyTitle={emptyTitle}
            getRowActions={rowActions}
            getRowKey={(row) => row.id ?? ''}
            getRowLabel={config.describe}
            loading={list.isPending}
            onRowPress={open}
            pagination={pagination}
            rows={list.data?.results ?? []}
          />
        )}
      </Stack>
      <ConfirmDialog
        confirmLabel={t('resource.deactivate')}
        loading={deactivate.isPending}
        message={t('resource.deactivateMessage')}
        onCancel={() => setRowToDeactivate(null)}
        onConfirm={confirmDeactivation}
        title={t('resource.deactivateTitle', {
          name: rowToDeactivate ? config.describe(rowToDeactivate) : '',
        })}
        tone="danger"
        visible={rowToDeactivate !== null}
      />
    </Screen>
  );
}
