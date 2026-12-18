import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { t } from '@/core/i18n';

import { Button } from '../actions/Button';
import { IconButton } from '../actions/IconButton';
import { EmptyState, LoadingState } from '../feedback/states';
import { useBreakpoint } from '../hooks/useBreakpoint';
import type { IconName } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESSABLE_CLASS } from '../internal/interaction';
import type { TextAlign } from '../typography/Text';
import { Text } from '../typography/Text';

export interface DataTableColumn<Row> {
  /** Identifica la columna. Sin `render`, también es la propiedad de la fila que se muestra. */
  key: string;
  title: string;
  /** Contenido de la celda. Si devuelve texto o número, se dibuja con el estilo de la tabla. */
  render?: (row: Row) => ReactNode;
  align?: TextAlign;
  /** Ancho fijo en px. Sin él, la columna se reparte el espacio libre con las demás. */
  width?: number;
  /** La columna no aparece en las tarjetas del tamaño compacto. */
  hideOnCompact?: boolean;
}

export interface DataTableRowAction {
  key: string;
  /** Nombre de la acción. Es lo que anuncia el lector de pantalla. */
  label: string;
  icon: IconName;
  onPress: () => void;
  /** `danger` para acciones delicadas, como inactivar: el icono va en rojo, sin fondo sólido. */
  variant?: 'ghost' | 'danger';
  disabled?: boolean;
}

export interface DataTablePagination {
  /** Página actual, empezando en 1. */
  page: number;
  /** Total de páginas, si se conoce. */
  pageCount?: number;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

export interface DataTableProps<Row extends object> {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  getRowKey: (row: Row) => string;
  /** Nombre de la tabla para el lector de pantalla. */
  accessibilityLabel: string;
  /** Si se pasa, cada fila se puede presionar. */
  onRowPress?: (row: Row) => void;
  /** Nombre de una fila presionable. Por omisión, el valor de su primera columna. */
  getRowLabel?: (row: Row) => string;
  /** Acciones de cada fila. Quien llama decide cuáles entrega: la tabla solo las dibuja. */
  getRowActions?: (row: Row) => readonly DataTableRowAction[];
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Paginación controlada por quien llama. Sin ella no se muestran los botones. */
  pagination?: DataTablePagination;
  testID?: string;
}

/** Lado, en px, del botón de una acción de fila. Coincide con `w-touch` del tema. */
export const ROW_ACTION_SIZE_PX = 48;
/** Margen horizontal total, en px, de la celda de acciones. Coincide con `px-2` del tema. */
export const ACTIONS_CELL_PADDING_PX = 16;

const ALIGN_ITEMS_CLASS: Record<TextAlign, string> = {
  left: 'items-start',
  center: 'items-center',
  right: 'items-end',
};

function isPlainText(content: ReactNode): content is string | number {
  return typeof content === 'string' || typeof content === 'number';
}

/** Contenido de una celda: lo que devuelve `render` o, si no hay, la propiedad `key` de la fila. */
function cellContent<Row extends object>(column: DataTableColumn<Row>, row: Row): ReactNode {
  if (column.render) {
    return column.render(row);
  }
  const value: unknown = (row as Record<string, unknown>)[column.key];
  if (value === null || value === undefined || value === '') {
    return t('common.emptyValue');
  }
  return String(value);
}

/**
 * Nombre de una fila: el valor de su primera columna de texto. Una columna que
 * dibuja otra cosa (una miniatura, una etiqueta) no sirve de nombre.
 */
function defaultRowLabel<Row extends object>(columns: readonly DataTableColumn<Row>[], row: Row) {
  for (const column of columns) {
    const content = cellContent(column, row);
    if (isPlainText(content)) {
      return String(content);
    }
  }
  return undefined;
}

interface CellProps {
  content: ReactNode;
  align?: TextAlign;
  weight?: 'regular' | 'semibold';
}

function Cell({ content, align = 'left', weight = 'regular' }: CellProps) {
  if (isPlainText(content)) {
    return (
      <Text align={align} weight={weight}>
        {content}
      </Text>
    );
  }
  // Lo que no es texto (miniatura, etiqueta) conserva su tamaño y solo se alinea.
  return <View className={ALIGN_ITEMS_CLASS[align]}>{content}</View>;
}

// En la fila, `danger` se dibuja discreto: un bloque rojo por registro grita demasiado.
const ROW_ACTION_VARIANT = { ghost: 'ghost', danger: 'dangerGhost' } as const;

interface RowActionsProps {
  actions: readonly DataTableRowAction[];
}

function RowActions({ actions }: RowActionsProps) {
  return (
    <>
      {actions.map((action) => (
        <IconButton
          accessibilityLabel={action.label}
          disabled={action.disabled}
          icon={action.icon}
          key={action.key}
          onPress={action.onPress}
          variant={ROW_ACTION_VARIANT[action.variant ?? 'ghost']}
        />
      ))}
    </>
  );
}

export interface PaginationBarProps {
  pagination: DataTablePagination;
  disabled: boolean;
  /** Dentro del marco de la tabla lleva margen; bajo las tarjetas se alinea con ellas. */
  framed: boolean;
}

/** Página actual y botones de anterior y siguiente. También va bajo los mosaicos. */
export function PaginationBar({ pagination, disabled, framed }: PaginationBarProps) {
  const { page, pageCount, hasPrevious, hasNext, onPrevious, onNext } = pagination;
  const pageLabel =
    pageCount === undefined
      ? t('dataTable.page', { page })
      : t('dataTable.pageOf', { page, pageCount });

  return (
    <View
      className={cx(
        'flex-row flex-wrap items-center justify-between gap-2',
        framed ? 'p-2' : 'pt-2',
      )}
    >
      <View className="px-2">
        <Text size="sm" tone="muted">
          {pageLabel}
        </Text>
      </View>
      <View className="flex-row items-center gap-2">
        <Button
          disabled={disabled || !hasPrevious}
          icon="chevron-left"
          label={t('dataTable.previous')}
          onPress={onPrevious}
          size="sm"
          variant="secondary"
        />
        <Button
          disabled={disabled || !hasNext}
          icon="chevron-right"
          label={t('dataTable.next')}
          onPress={onNext}
          size="sm"
          variant="secondary"
        />
      </View>
    </View>
  );
}

interface BodyProps<Row extends object> {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  getRowKey: (row: Row) => string;
  rowLabel: (row: Row) => string | undefined;
  onRowPress?: (row: Row) => void;
  getRowActions?: (row: Row) => readonly DataTableRowAction[];
}

const PRESSABLE_ROW_CLASS = `${PRESSABLE_CLASS} hover:bg-surface-muted active:bg-surface-pressed`;

/** Tamaño expandido: tabla con encabezados y una fila por registro. */
function TableBody<Row extends object>({
  columns,
  rows,
  getRowKey,
  rowLabel,
  onRowPress,
  getRowActions,
}: BodyProps<Row>) {
  const actionsByRow = new Map(rows.map((row) => [row, getRowActions?.(row) ?? []]));
  const maxActions = Math.max(0, ...[...actionsByRow.values()].map((actions) => actions.length));
  // Las filas son cajas independientes: la columna de acciones necesita un
  // ancho fijo para quedar alineada con su encabezado en todas ellas.
  const actionsCellStyle = { width: maxActions * ROW_ACTION_SIZE_PX + ACTIONS_CELL_PADDING_PX };
  const columnStyle = (column: DataTableColumn<Row>) =>
    column.width === undefined ? undefined : { width: column.width };
  const columnClass = (column: DataTableColumn<Row>) =>
    cx('justify-center px-4 py-2', column.width === undefined && 'min-w-0 flex-1');

  return (
    <>
      <View className="flex-row border-b border-border bg-surface-muted" role="row">
        {columns.map((column) => (
          <View
            className={columnClass(column)}
            key={column.key}
            role="columnheader"
            style={columnStyle(column)}
          >
            <Text align={column.align} numberOfLines={1} size="sm" tone="muted" weight="semibold">
              {column.title}
            </Text>
          </View>
        ))}
        {maxActions > 0 ? (
          <View className="justify-center px-2 py-2" role="columnheader" style={actionsCellStyle}>
            <Text align="right" size="sm" tone="muted" weight="semibold">
              {t('dataTable.actionsColumn')}
            </Text>
          </View>
        ) : null}
      </View>

      {rows.map((row) => {
        const cells = columns.map((column) => (
          <View
            className={columnClass(column)}
            key={column.key}
            role="cell"
            style={columnStyle(column)}
          >
            <Cell align={column.align} content={cellContent(column, row)} />
          </View>
        ));

        return (
          <View
            className="min-h-touch flex-row items-stretch border-b border-border"
            key={getRowKey(row)}
            role="row"
          >
            {onRowPress ? (
              <Pressable
                accessibilityLabel={rowLabel(row)}
                className={cx('flex-1 flex-row', PRESSABLE_ROW_CLASS)}
                onPress={() => onRowPress(row)}
                role="button"
              >
                {cells}
              </Pressable>
            ) : (
              <View className="flex-1 flex-row">{cells}</View>
            )}
            {maxActions > 0 ? (
              <View
                className="flex-row items-center justify-end px-2"
                role="cell"
                style={actionsCellStyle}
              >
                <RowActions actions={actionsByRow.get(row) ?? []} />
              </View>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

/** Tamaño compacto: una tarjeta por registro, con la primera columna como título. */
function CardList<Row extends object>({
  columns,
  rows,
  getRowKey,
  rowLabel,
  onRowPress,
  getRowActions,
}: BodyProps<Row>) {
  const visibleColumns = columns.filter((column) => !column.hideOnCompact);

  return (
    <View className="gap-2" role="list">
      {rows.map((row) => {
        const actions = getRowActions?.(row) ?? [];
        // Si la primera columna no es texto (una miniatura), va a la izquierda
        // del título en lugar de hacer de título.
        const [firstColumn, ...otherColumns] = visibleColumns;
        const firstContent = firstColumn ? cellContent(firstColumn, row) : undefined;
        const hasLeadingMedia =
          firstColumn !== undefined && !isPlainText(firstContent) && otherColumns.length > 0;
        const [titleColumn, ...detailColumns] = hasLeadingMedia ? otherColumns : visibleColumns;
        const details = (
          <>
            {titleColumn ? (
              <Cell content={cellContent(titleColumn, row)} weight="semibold" />
            ) : null}
            {detailColumns.map((column) => (
              <View className="flex-row items-center justify-between gap-4" key={column.key}>
                <Text size="sm" tone="muted">
                  {column.title}
                </Text>
                <View className="shrink">
                  <Cell align="right" content={cellContent(column, row)} />
                </View>
              </View>
            ))}
          </>
        );
        const fields = hasLeadingMedia ? (
          <View className="flex-row items-start gap-3">
            {firstContent}
            <View className="flex-1 gap-2">{details}</View>
          </View>
        ) : (
          details
        );

        return (
          <View
            className="overflow-hidden rounded-xl border border-border bg-surface"
            key={getRowKey(row)}
            role="listitem"
          >
            {onRowPress ? (
              <Pressable
                accessibilityLabel={rowLabel(row)}
                className={cx('gap-2 p-4', PRESSABLE_ROW_CLASS)}
                onPress={() => onRowPress(row)}
                role="button"
              >
                {fields}
              </Pressable>
            ) : (
              <View className="gap-2 p-4">{fields}</View>
            )}
            {actions.length > 0 ? (
              <View className="flex-row items-center justify-end gap-1 border-t border-border px-2 py-1">
                <RowActions actions={actions} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * Tabla genérica de registros. En expandido es una tabla; en compacto, una
 * lista de tarjetas. No pide datos ni decide permisos: dibuja lo que recibe.
 *
 * Dibuja todas las filas que le llegan, sin virtualizar: está pensada para
 * recibir una página a la vez.
 */
export function DataTable<Row extends object>({
  columns,
  rows,
  getRowKey,
  accessibilityLabel,
  onRowPress,
  getRowLabel,
  getRowActions,
  loading = false,
  emptyTitle = t('dataTable.emptyTitle'),
  emptyDescription = t('dataTable.emptyDescription'),
  pagination,
  testID,
}: DataTableProps<Row>) {
  const isExpanded = useBreakpoint() === 'expanded';
  const rowLabel = (row: Row) => getRowLabel?.(row) ?? defaultRowLabel(columns, row);
  const bodyProps = { columns, rows, getRowKey, rowLabel, onRowPress, getRowActions };

  // Las tarjetas del tamaño compacto traen su propio marco; la tabla y los
  // estados de carga y vacío usan el marco del componente.
  const showsCards = !isExpanded && !loading && rows.length > 0;

  let body: ReactNode;
  if (loading) {
    body = <LoadingState />;
  } else if (rows.length === 0) {
    body = <EmptyState description={emptyDescription} title={emptyTitle} />;
  } else {
    body = showsCards ? <CardList {...bodyProps} /> : <TableBody {...bodyProps} />;
  }

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      className={cx('overflow-hidden rounded-xl', !showsCards && 'border border-border bg-surface')}
      role={isExpanded ? 'table' : undefined}
      testID={testID}
    >
      {body}
      {pagination ? (
        <PaginationBar disabled={loading} framed={!showsCards} pagination={pagination} />
      ) : null}
    </View>
  );
}
