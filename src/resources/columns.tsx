import type { ReactNode } from 'react';

import { useCatalogs } from '@/core/catalogs';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import type { DataTableColumn, IconName } from '@/ui';
import { Badge, Thumbnail } from '@/ui';

import type { ColumnConfig } from './types';

/** Ancho de una columna de miniaturas: cabe la miniatura y su encabezado, sin repartirse el espacio. */
const IMAGE_COLUMN_WIDTH = 96;

/**
 * Cómo se dibuja el valor de una columna: texto, etiqueta de color o
 * miniatura. Lo comparten la lista, las secciones y los datos del detalle.
 */
export function useColumnRenderer() {
  const catalogs = useCatalogs();
  const mediaUrl = useMediaUrl();

  return function render<Row>(
    column: ColumnConfig<Row>,
    row: Row,
    fallbackIcon: IconName,
  ): ReactNode {
    const value = column.value(row, { catalogs: catalogs.data }) || t('common.emptyValue');
    if (column.image) {
      return (
        <Thumbnail
          accessibilityLabel={value}
          fallbackIcon={fallbackIcon}
          imageUrl={mediaUrl(column.image(row))}
          size="sm"
        />
      );
    }
    return column.tone ? <Badge label={value} tone={column.tone(row)} /> : value;
  };
}

/** Columnas de la configuración, listas para la tabla. */
export function useTableColumns<Row>(
  columns: readonly ColumnConfig<Row>[],
  fallbackIcon: IconName,
): DataTableColumn<Row>[] {
  const render = useColumnRenderer();
  return columns.map((column) => ({
    key: column.key,
    title: column.title,
    align: column.align,
    hideOnCompact: column.hideOnCompact,
    width: column.image ? IMAGE_COLUMN_WIDTH : undefined,
    render: (row) => render(column, row, fallbackIcon),
  }));
}
