import { useState } from 'react';

import { t } from '@/core/i18n';

import { Badge } from '../../data/Badge';
import type { DataTableColumn } from '../../data/DataTable';
import { DataTable } from '../../data/DataTable';
import { ConfirmDialog } from '../../feedback/ConfirmDialog';
import { Modal } from '../../feedback/Modal';
import { useToast } from '../../feedback/Toast';
import { SearchField } from '../../forms/SearchField';
import { Switch } from '../../forms/Switch';
import { Card } from '../../layout/Card';
import { Screen } from '../../layout/Screen';
import { Row } from '../../layout/Stack';
import { Thumbnail } from '../../media/Thumbnail';
import { Text } from '../../typography/Text';
import type { IconName } from '../../icons/Icon';
import type { SampleCategory, SampleProduct } from '../sampleData';
import {
  formatSampleMoney,
  LOW_STOCK_THRESHOLD,
  SAMPLE_CATEGORY_LABELS,
  SAMPLE_PRODUCTS,
} from '../sampleData';

const PAGE_SIZE = 5;
const IMAGE_COLUMN_WIDTH = 96;
const SKU_COLUMN_WIDTH = 120;
const PRICE_COLUMN_WIDTH = 120;
const STOCK_COLUMN_WIDTH = 160;

function StockBadge({ stock }: { stock: number }) {
  if (stock === 0) {
    return <Badge label={t('showcase.data.outOfStock')} tone="danger" />;
  }
  if (stock < LOW_STOCK_THRESHOLD) {
    return <Badge label={t('showcase.data.lowStock', { stock })} tone="warning" />;
  }
  return <Badge label={t('showcase.data.inStock', { stock })} tone="success" />;
}

// Los productos de ejemplo no tienen foto: la miniatura muestra el icono de su categoría.
const CATEGORY_ICONS: Record<SampleCategory, IconName> = {
  papeleria: 'notebook-outline',
  ferreteria: 'hammer-wrench',
  abarrotes: 'basket-outline',
};

const COLUMNS: readonly DataTableColumn<SampleProduct>[] = [
  {
    key: 'image',
    title: t('showcase.data.columnImage'),
    width: IMAGE_COLUMN_WIDTH,
    render: (product) => (
      <Thumbnail
        accessibilityLabel={t('showcase.media.productImage', { name: product.name })}
        fallbackIcon={CATEGORY_ICONS[product.category]}
        size="sm"
      />
    ),
  },
  { key: 'name', title: t('showcase.data.columnName') },
  { key: 'sku', title: t('showcase.data.columnSku'), width: SKU_COLUMN_WIDTH, hideOnCompact: true },
  {
    key: 'category',
    title: t('showcase.data.columnCategory'),
    render: (product) => SAMPLE_CATEGORY_LABELS[product.category],
  },
  {
    key: 'price',
    title: t('showcase.data.columnPrice'),
    align: 'right',
    width: PRICE_COLUMN_WIDTH,
    render: (product) => formatSampleMoney(product.price),
  },
  {
    key: 'stock',
    title: t('showcase.data.columnStock'),
    width: STOCK_COLUMN_WIDTH,
    render: (product) => <StockBadge stock={product.stock} />,
  },
];

/** Tabla genérica con búsqueda, paginación, fila presionable, acciones y sus estados. */
export function DataSection() {
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<SampleProduct | null>(null);
  const [toInactivate, setToInactivate] = useState<SampleProduct | null>(null);
  const [inactiveIds, setInactiveIds] = useState<readonly string[]>([]);

  const normalizedQuery = query.trim().toLowerCase();
  const matches = SAMPLE_PRODUCTS.filter(
    (product) =>
      !inactiveIds.includes(product.id) &&
      (product.name.toLowerCase().includes(normalizedQuery) ||
        product.sku.toLowerCase().includes(normalizedQuery)),
  );
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = matches.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const search = (text: string) => {
    setQuery(text);
    setPage(1);
  };
  const confirmInactivate = () => {
    if (toInactivate) {
      setInactiveIds((ids) => [...ids, toInactivate.id]);
      showToast({
        message: t('showcase.data.inactivated', { name: toInactivate.name }),
        tone: 'success',
      });
    }
    setToInactivate(null);
  };

  return (
    <Screen
      subtitle={t('showcase.data.subtitle')}
      testID="showcase-data"
      title={t('showcase.data.title')}
    >
      <Card gap="md">
        <SearchField
          onChangeText={search}
          placeholder={t('showcase.data.searchPlaceholder')}
          value={query}
        />
        <Switch
          label={t('showcase.data.simulateLoading')}
          onValueChange={setLoading}
          value={loading}
        />
      </Card>

      <DataTable
        accessibilityLabel={t('showcase.data.tableLabel')}
        columns={COLUMNS}
        emptyDescription={t('showcase.data.emptyDescription')}
        emptyTitle={t('showcase.data.emptyTitle')}
        getRowActions={(product) => [
          {
            key: 'edit',
            label: t('showcase.data.edit', { name: product.name }),
            icon: 'pencil',
            onPress: () =>
              showToast({ message: t('showcase.data.editing', { name: product.name }) }),
          },
          {
            key: 'inactivate',
            label: t('showcase.data.inactivate', { name: product.name }),
            icon: 'archive-arrow-down',
            onPress: () => setToInactivate(product),
            variant: 'danger',
          },
        ]}
        getRowKey={(product) => product.id}
        loading={loading}
        onRowPress={setDetail}
        pagination={{
          page: currentPage,
          pageCount,
          hasPrevious: currentPage > 1,
          hasNext: currentPage < pageCount,
          onPrevious: () => setPage(currentPage - 1),
          onNext: () => setPage(currentPage + 1),
        }}
        rows={pageRows}
      />

      <Modal onClose={() => setDetail(null)} title={detail?.name ?? ''} visible={detail !== null}>
        {detail ? (
          <>
            <Row gap="sm" justify="between">
              <Text tone="muted">{t('showcase.data.columnSku')}</Text>
              <Text>{detail.sku}</Text>
            </Row>
            <Row gap="sm" justify="between">
              <Text tone="muted">{t('showcase.data.columnCategory')}</Text>
              <Text>{SAMPLE_CATEGORY_LABELS[detail.category]}</Text>
            </Row>
            <Row gap="sm" justify="between">
              <Text tone="muted">{t('showcase.data.columnPrice')}</Text>
              <Text tabular weight="semibold">
                {formatSampleMoney(detail.price)}
              </Text>
            </Row>
            <Row gap="sm" justify="between">
              <Text tone="muted">{t('showcase.data.columnStock')}</Text>
              <StockBadge stock={detail.stock} />
            </Row>
          </>
        ) : null}
      </Modal>

      <ConfirmDialog
        confirmLabel={t('showcase.data.inactivateConfirm')}
        message={t('showcase.data.inactivateMessage', { name: toInactivate?.name ?? '' })}
        onCancel={() => setToInactivate(null)}
        onConfirm={confirmInactivate}
        title={t('showcase.data.inactivateTitle')}
        tone="danger"
        visible={toInactivate !== null}
      />
    </Screen>
  );
}
