import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { errorMessage } from '@/core/api';
import { useCatalogs } from '@/core/catalogs';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import { usePermissions } from '@/core/permissions';
import type { DataTableColumn, DataTableRowAction } from '@/ui';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  ErrorState,
  Screen,
  SearchField,
  Stack,
  Thumbnail,
  useToast,
} from '@/ui';

import { PAGE_SIZE, useDeactivateResource, useResourceList } from './data';
import type { ResourceConfig, ResourceRow } from './types';

/** Espera tras la última tecla antes de buscar, para no pedir una lista por letra. */
const SEARCH_DELAY_MS = 300;
/** Ancho de una columna de miniaturas: cabe la miniatura y su encabezado, sin repartirse el espacio. */
const IMAGE_COLUMN_WIDTH = 96;

function useDebounced(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export interface ResourceListScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** Ruta de la lista en la app: `/catalog/products`. */
  basePath: string;
}

/**
 * Lista de cualquier recurso: columnas, búsqueda, paginación y acciones según
 * los permisos de la sesión. Muestra solo lo activo.
 */
export function ResourceListScreen<Row extends ResourceRow>({
  config,
  basePath,
}: ResourceListScreenProps<Row>) {
  const router = useRouter();
  const can = usePermissions();
  const { showToast } = useToast();
  const catalogs = useCatalogs();
  const mediaUrl = useMediaUrl();
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText.trim(), SEARCH_DELAY_MS);
  const [rowToDeactivate, setRowToDeactivate] = useState<Row | null>(null);
  const list = useResourceList(config, page, search);
  const deactivate = useDeactivateResource(config);

  const { create, update, deactivate: deactivatePermission } = config.permissions;
  const canCreate = create !== undefined && can(create);
  const canUpdate = update !== undefined && can(update);
  const canDeactivate = deactivatePermission !== undefined && can(deactivatePermission);

  const columns: DataTableColumn<Row>[] = config.columns.map((column) => ({
    key: column.key,
    title: column.title,
    align: column.align,
    hideOnCompact: column.hideOnCompact,
    width: column.image ? IMAGE_COLUMN_WIDTH : undefined,
    render: (row) => {
      const value = column.value(row, { catalogs: catalogs.data }) || t('common.emptyValue');
      if (column.image) {
        return (
          <Thumbnail
            accessibilityLabel={value}
            fallbackIcon={config.icon}
            imageUrl={mediaUrl(column.image(row))}
            size="sm"
          />
        );
      }
      return column.tone ? <Badge label={value} tone={column.tone(row)} /> : value;
    },
  }));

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

  return (
    <Screen
      actions={
        canCreate ? (
          <Button
            icon="plus"
            label={t('resource.new', { singular: config.singular })}
            onPress={() => router.push(`${basePath}/new`)}
          />
        ) : undefined
      }
      subtitle={list.data ? t('resource.count', { count: total }) : undefined}
      title={config.title}
    >
      <Stack gap="md">
        {config.searchPlaceholder ? (
          <SearchField
            accessibilityLabel={config.searchPlaceholder}
            onChangeText={(text) => {
              setSearchText(text);
              setPage(1);
            }}
            placeholder={config.searchPlaceholder}
            value={searchText}
          />
        ) : null}
        {list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : (
          <DataTable
            accessibilityLabel={config.title}
            columns={columns}
            emptyDescription={
              search
                ? t('resource.emptySearch', { search })
                : t('resource.emptyDescription', { title: config.title.toLowerCase() })
            }
            emptyTitle={t('resource.emptyTitle', { title: config.title.toLowerCase() })}
            getRowActions={rowActions}
            getRowKey={(row) => row.id ?? ''}
            getRowLabel={config.describe}
            loading={list.isPending}
            onRowPress={(row) => router.push(`${basePath}/${row.id}`)}
            pagination={
              pageCount > 1
                ? {
                    page,
                    pageCount,
                    hasPrevious: page > 1,
                    hasNext: page < pageCount,
                    onPrevious: () => setPage((current) => Math.max(1, current - 1)),
                    onNext: () => setPage((current) => current + 1),
                  }
                : undefined
            }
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
