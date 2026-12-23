import type { Dispatch } from 'react';
import { useEffect, useRef, useState } from 'react';

import type { Schemas } from '@/core/api';
import { catalogRow, useCatalogs } from '@/core/catalogs';
import { formatDecimal, formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import { ResourceListScreen, useFieldOptions, useResourceRow } from '@/resources';
import type { DataTableColumn, ScanNotice } from '@/ui';
import {
  Banner,
  Button,
  CAMERA_SCANNER_SUPPORTED,
  CameraScanner,
  DataTable,
  Divider,
  EmptyState,
  Heading,
  IconButton,
  Modal,
  NumberField,
  Row,
  ScrollArea,
  Select,
  Stack,
  Text,
  useFitsAside,
  useKeyboardScanner,
  useToast,
} from '@/ui';

import { products } from '../catalog';
import { customers } from '../customers';
import type { CartAction, CartLine, CartRow, CartSummary, MissingData } from './cart';
import {
  MAX_QUANTITY,
  MIN_QUANTITY,
  QUANTITY_DECIMALS,
  summarizeCart,
  variantDescription,
} from './cart';
import { useCodeLookup, usePricesIncludeTax, useSaleProducts } from './saleData';
import { useCurrentSale } from './SaleProvider';

/** El permiso que la API pide para registrar una venta. */
export const SALE_PERMISSION = 'ventas.venta.crear';

const NO_DISCOUNT = '0';
/** Cómo se lee un código aquí: con la cámara en Android y con un lector de teclado en web. */
const SCAN_HINT = CAMERA_SCANNER_SUPPORTED
  ? t('sales.scan.hintCamera')
  : t('sales.scan.hintKeyboard');

type Product = Schemas['Product'];

/** Una presentación que se puede vender. */
interface SellableRow {
  variantId: string;
  productId: string;
  description: string;
  sku: string | null;
  price: string;
}

const SELLABLE_COLUMNS: DataTableColumn<SellableRow>[] = [
  { key: 'description', title: t('sales.pos.presentation') },
  { key: 'sku', title: t('sales.pos.sku') },
  {
    key: 'price',
    title: t('sales.pos.price'),
    align: 'right',
    render: (row) => formatMoney(row.price),
  },
];

const MISSING_MESSAGE: Record<MissingData, string> = {
  priceRule: t('sales.pos.missingPriceRule'),
  unavailable: t('sales.pos.missingUnavailable'),
  customerDiscount: t('sales.pos.missingCustomerDiscount'),
  failed: t('sales.pos.missingFailed'),
};

/** Las presentaciones activas del producto, cada una con su precio. */
function sellableRows(product: Product): SellableRow[] {
  return (product.variants ?? []).flatMap((variant) =>
    product.id && variant.id
      ? [
          {
            variantId: variant.id,
            productId: product.id,
            description: variantDescription(product.name, variant.name),
            sku: variant.sku ?? null,
            price: variant.price,
          },
        ]
      : [],
  );
}

/** Entre qué presentaciones hay que elegir, y por qué. */
interface Choice {
  title: string;
  /** Lo que anuncia la lista: qué se está eligiendo. */
  label: string;
  rows: SellableRow[];
}

interface PresentationDialogProps {
  choice: Choice;
  onPick: (row: SellableRow) => void;
  onClose: () => void;
}

/** Cuál se agrega: de un producto con varias presentaciones o de un código que no es de una sola. */
function PresentationDialog({ choice, onPick, onClose }: PresentationDialogProps) {
  return (
    <Modal onClose={onClose} title={choice.title} visible>
      <DataTable
        accessibilityLabel={choice.label}
        columns={SELLABLE_COLUMNS}
        getRowKey={(row) => row.variantId}
        getRowLabel={(row) => t('sales.pos.add', { name: row.description })}
        onRowPress={onPick}
        rows={choice.rows}
      />
    </Modal>
  );
}

/** La unidad de una partida, del catálogo de unidades: si admite decimales y cómo se abrevia. */
function useUnits() {
  const catalogs = useCatalogs();
  return (unitId: number | null) => {
    const unit = catalogRow(catalogs.data, 'units', unitId);
    return {
      // Sin el catálogo no se sabe: se vende por pieza, que la API acepta en toda unidad.
      decimals: unit?.allows_decimals === true ? QUANTITY_DECIMALS : 0,
      abbreviation: typeof unit?.abbreviation === 'string' ? unit.abbreviation : undefined,
    };
  };
}

interface QuantityDialogProps {
  row: CartRow;
  decimals: number;
  suffix: string | undefined;
  onSave: (quantity: number) => void;
  onClose: () => void;
}

function QuantityDialog({ row, decimals, suffix, onSave, onClose }: QuantityDialogProps) {
  const [quantity, setQuantity] = useState<number | null>(row.quantity);
  const valid = quantity !== null && quantity >= MIN_QUANTITY && quantity <= MAX_QUANTITY;
  const save = () => {
    if (valid) {
      onSave(quantity);
    }
  };
  return (
    <Modal
      footer={
        <Row gap="sm" justify="end">
          <Button label={t('common.cancel')} onPress={onClose} variant="secondary" />
          <Button disabled={!valid} label={t('resource.save')} onPress={save} />
        </Row>
      }
      onClose={onClose}
      size="sm"
      title={row.description}
      visible
    >
      <NumberField
        autoFocus
        decimals={decimals}
        helpText={decimals === 0 ? t('sales.pos.wholeOnly') : undefined}
        label={t('sales.pos.quantity')}
        onChangeValue={setQuantity}
        onSubmit={save}
        suffix={suffix}
        value={quantity}
      />
    </Modal>
  );
}

interface CustomerFieldProps {
  value: string | null;
  onChange: (customerId: string | null) => void;
}

/** El cliente de la venta, de los mismos clientes que la pantalla de Clientes. */
function CustomerField({ value, onChange }: CustomerFieldProps) {
  const { options } = useFieldOptions({ kind: 'resource', path: customers.path });
  return (
    <Select
      clearable
      helpText={t('sales.pos.customerHelp')}
      label={t('sales.pos.customer')}
      onChange={(customerId) => onChange(customerId === null ? null : String(customerId))}
      options={options}
      searchable
      value={value}
    />
  );
}

/**
 * El porcentaje que la API descuenta al cliente: el suyo si es VIP y cero si
 * no. `null` cuando no se conoce (el dispositivo solo guarda su nombre) y
 * `undefined` mientras se pide.
 */
function useCustomerRate(customerId: string | null): string | null | undefined {
  const customer = useResourceRow(customers, customerId ?? undefined);
  if (customerId === null) {
    return NO_DISCOUNT;
  }
  if (customer.isPending) {
    return undefined;
  }
  const { is_vip: isVip, discount_rate: rate } = customer.data ?? {};
  if (isVip === false) {
    return NO_DISCOUNT;
  }
  return isVip === true && rate !== undefined ? rate : null;
}

interface TotalsProps {
  summary: CartSummary;
}

function Totals({ summary }: TotalsProps) {
  const { totals } = summary;
  const amount = (value: string | undefined) =>
    value === undefined ? t('sales.pos.unconfirmed') : formatMoney(value);
  const lines: [string, string, string | undefined][] = [
    ['subtotal', t('sales.pos.subtotal'), totals?.subtotal],
    ['discount', t('sales.pos.discount'), totals?.discount],
    ['tax', t('sales.pos.tax'), totals?.tax],
  ];
  return (
    <Stack gap="sm">
      {summary.missing.map((reason) => (
        <Banner key={reason} message={MISSING_MESSAGE[reason]} tone="warning" />
      ))}
      {lines.map(([key, label, value]) => (
        <Row justify="between" key={key}>
          <Text tone="muted">{label}</Text>
          <Text tabular testID={`sale-${key}`}>
            {amount(value)}
          </Text>
        </Row>
      ))}
      <Divider />
      <Row justify="between">
        <Text size="lg" weight="semibold">
          {t('sales.pos.total')}
        </Text>
        <Text size="xl" tabular testID="sale-total" weight="bold">
          {amount(totals?.total)}
        </Text>
      </Row>
    </Stack>
  );
}

interface CartLineItemProps {
  row: CartRow;
  unit: string | undefined;
  dispatch: Dispatch<CartAction>;
  onEdit: () => void;
}

/** Una partida: qué es, cuánto lleva y cuánto importa, con sus botones. */
function CartLineItem({ row, unit, dispatch, onEdit }: CartLineItemProps) {
  const { variantId, description: name, quantity } = row;
  const setQuantity = (next: number) =>
    dispatch({ type: 'setQuantity', variantId, quantity: next });
  return (
    <Stack gap="xs">
      <Row align="start" gap="md" justify="between">
        <Stack grow>
          <Text weight="semibold">
            {row.available ? name : t('sales.pos.unavailable', { name })}
          </Text>
          {row.unitPrice === null ? null : (
            <Text size="sm" tone="muted">
              {t('sales.pos.unitPrice', { price: formatMoney(row.unitPrice) })}
            </Text>
          )}
        </Stack>
        <Text tabular weight="semibold">
          {formatMoney(row.amount)}
        </Text>
      </Row>
      <Row justify="between">
        <Row gap="xs">
          <IconButton
            accessibilityLabel={t('sales.pos.decrease', { name })}
            // La última pieza no se quita restando: la partida se retira.
            disabled={quantity - 1 < MIN_QUANTITY}
            icon="minus"
            onPress={() => setQuantity(quantity - 1)}
            variant="secondary"
          />
          <Button
            accessibilityLabel={t('sales.pos.changeQuantity', { name })}
            label={[formatDecimal(quantity, QUANTITY_DECIMALS), unit].filter(Boolean).join(' ')}
            onPress={onEdit}
            variant="ghost"
          />
          <IconButton
            accessibilityLabel={t('sales.pos.increase', { name })}
            disabled={quantity + 1 > MAX_QUANTITY}
            icon="plus"
            onPress={() => setQuantity(quantity + 1)}
            variant="secondary"
          />
        </Row>
        <IconButton
          accessibilityLabel={t('sales.pos.remove', { name })}
          icon="close"
          onPress={() => dispatch({ type: 'remove', variantId })}
          variant="dangerGhost"
        />
      </Row>
      <Divider />
    </Stack>
  );
}

interface CartProps {
  summary: CartSummary;
}

/** El cliente y las partidas. Los totales van aparte, para que siempre queden a la vista. */
function Cart({ summary }: CartProps) {
  const can = usePermissions();
  const unitOf = useUnits();
  const { dispatch, customerId, setCustomerId } = useCurrentSale();
  const [editing, setEditing] = useState<string | null>(null);
  const edited = summary.rows.find((row) => row.variantId === editing);

  return (
    <Stack gap="md">
      {can(customers.permissions.view) ? (
        <CustomerField onChange={setCustomerId} value={customerId} />
      ) : null}
      {summary.rows.length === 0 ? (
        <EmptyState
          description={`${t('sales.pos.emptyCartDescription')} ${SCAN_HINT}`}
          icon="cart-outline"
          title={t('sales.pos.emptyCartTitle')}
        />
      ) : (
        summary.rows.map((row) => (
          <CartLineItem
            dispatch={dispatch}
            key={row.variantId}
            onEdit={() => setEditing(row.variantId)}
            row={row}
            unit={unitOf(row.unitId).abbreviation}
          />
        ))
      )}
      {edited ? (
        <QuantityDialog
          decimals={unitOf(edited.unitId).decimals}
          onClose={() => setEditing(null)}
          onSave={(quantity) => {
            dispatch({ type: 'setQuantity', variantId: edited.variantId, quantity });
            setEditing(null);
          }}
          row={edited}
          suffix={unitOf(edited.unitId).abbreviation}
        />
      ) : null}
    </Stack>
  );
}

function useCartSummary(lines: readonly CartLine[], customerId: string | null): CartSummary {
  const productIds = [...new Set(lines.map((line) => line.productId))];
  const saleProducts = useSaleProducts(productIds);
  return summarizeCart({
    lines,
    products: saleProducts.byId,
    productsFailed: saleProducts.failed,
    pricesIncludeTax: usePricesIncludeTax(),
    customerRate: useCustomerRate(customerId),
  });
}

/** El resumen del carrito en una línea: cuántas partidas lleva y cuánto suma. */
function cartLabel(summary: CartSummary): string {
  return summary.rows.length === 0
    ? t('sales.pos.cart')
    : t('sales.pos.cartTab', {
        count: summary.rows.length,
        total: summary.totals ? formatMoney(summary.totals.total) : t('sales.pos.unconfirmed'),
      });
}

interface CartPlaceProps extends CartProps {
  /** Abre la cámara para leer códigos. Sin él, el dispositivo no lee con cámara. */
  onOpenScanner?: () => void;
}

function ScanButton({ onPress }: { onPress: () => void }) {
  return (
    <Button
      accessibilityLabel={t('sales.scan.title')}
      icon="barcode-scan"
      label={t('sales.scan.open')}
      onPress={onPress}
      variant="secondary"
    />
  );
}

/** El carrito al costado del catálogo: las partidas se desplazan y los totales quedan fijos. */
function CartAside({ summary, onOpenScanner }: CartPlaceProps) {
  return (
    <Stack grow>
      <Row justify="between" padding="md">
        <Heading level={2}>{t('sales.pos.cart')}</Heading>
        {onOpenScanner ? <ScanButton onPress={onOpenScanner} /> : null}
      </Row>
      <Divider />
      <ScrollArea grow padding="md">
        <Cart summary={summary} />
      </ScrollArea>
      <Divider />
      <Stack padding="md">
        <Totals summary={summary} />
      </Stack>
    </Stack>
  );
}

/** Donde el carrito no cabe al costado: una barra que dice cuánto lleva y lo abre encima. */
function CartBar({ summary, onOpenScanner }: CartPlaceProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row gap="sm">
        {onOpenScanner ? <ScanButton onPress={onOpenScanner} /> : null}
        <Stack grow>
          <Button
            accessibilityHint={t('sales.pos.cartOpen')}
            icon="cart-outline"
            label={cartLabel(summary)}
            onPress={() => setOpen(true)}
            size="lg"
          />
        </Stack>
      </Row>
      <Modal
        footer={
          <Stack grow>
            <Totals summary={summary} />
          </Stack>
        }
        onClose={() => setOpen(false)}
        title={t('sales.pos.cart')}
        visible={open}
      >
        <Cart summary={summary} />
      </Modal>
    </>
  );
}

export interface SaleScreenProps {
  /** Ruta de la lista de productos en la app. */
  basePath: string;
}

/**
 * Productos para quien puede vender: el mismo catálogo de mosaicos, donde tocar
 * un producto o leer su código lo agrega al carrito. Ver, crear, importar y
 * editar siguen aparte y con sus permisos. Todavía no cobra ni registra la venta.
 */
export function SaleScreen({ basePath }: SaleScreenProps) {
  const fitsAside = useFitsAside();
  const { showToast } = useToast();
  const { lines, dispatch, customerId, view, setView } = useCurrentSale();
  const summary = useCartSummary(lines, customerId);
  const lookup = useCodeLookup();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState<ScanNotice | null>(null);
  // Una búsqueda que termina cuando la pantalla ya no está no agrega ni avisa nada.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const add = ({ variantId, productId, description }: SellableRow) =>
    dispatch({ type: 'add', line: { variantId, productId, description } });

  const select = (product: Product) => {
    const [first, ...others] = sellableRows(product);
    if (!first) {
      showToast({
        message: t('sales.pos.noPresentations', { name: product.name }),
        tone: 'warning',
      });
    } else if (others.length > 0) {
      setChoice({
        title: product.name,
        label: t('sales.pos.pick', { name: product.name }),
        rows: sellableRows(product),
      });
    } else {
      add(first);
    }
  };

  const selectLabel = (product: Product) => {
    const key = sellableRows(product).length > 1 ? 'sales.pos.pick' : 'sales.pos.add';
    return [t(key, { name: product.name }), products.tiles?.subtitle?.(product)]
      .filter(Boolean)
      .join(', ');
  };

  /**
   * Agrega la presentación cuyo código es exactamente el leído. Devuelve qué
   * avisar, o `null` si no hay nada que avisar aquí.
   */
  const scan = async (code: string): Promise<ScanNotice | null> => {
    if (!lookup) {
      return { tone: 'warning', message: t('sales.scan.notReady', { code }) };
    }
    let matches: SellableRow[];
    try {
      matches = (await lookup(code)).flatMap(({ variantId, product }) =>
        sellableRows(product).filter((row) => row.variantId === variantId),
      );
    } catch {
      return open.current ? { tone: 'danger', message: t('sales.scan.failed', { code }) } : null;
    }
    if (!open.current) {
      return null;
    }
    const [first, ...others] = matches;
    if (!first) {
      return { tone: 'warning', message: t('sales.scan.notFound', { code }) };
    }
    if (others.length > 0) {
      // Nunca se elige por la persona: la cámara se cierra y se pregunta cuál.
      setScanning(false);
      setChoice({
        title: t('sales.scan.ambiguousTitle', { code }),
        label: t('sales.scan.ambiguous', { code }),
        rows: matches,
      });
      return null;
    }
    add(first);
    return { tone: 'success', message: t('sales.scan.added', { name: first.description }) };
  };

  // El lector de teclado no se escucha mientras se elige una presentación.
  useKeyboardScanner((code) => {
    void scan(code).then((notice) => {
      if (notice) {
        showToast(notice);
      }
    });
  }, choice === null);

  const openScanner = CAMERA_SCANNER_SUPPORTED
    ? () => {
        setScanNotice(null);
        setScanning(true);
      }
    : undefined;

  return (
    <>
      <ResourceListScreen
        aside={fitsAside ? <CartAside onOpenScanner={openScanner} summary={summary} /> : undefined}
        basePath={basePath}
        config={products}
        footer={fitsAside ? undefined : <CartBar onOpenScanner={openScanner} summary={summary} />}
        onChangeView={setView}
        select={{ label: selectLabel, onSelect: select }}
        view={view}
      />
      <CameraScanner
        caption={cartLabel(summary)}
        notice={scanNotice}
        onClose={() => setScanning(false)}
        // El aviso es de la última lectura: una nueva lo reemplaza cuando termina.
        onScan={(code) => void scan(code).then(setScanNotice)}
        testID="sale-camera"
        title={t('sales.scan.title')}
        visible={scanning}
      />
      {choice ? (
        <PresentationDialog
          choice={choice}
          onClose={() => setChoice(null)}
          onPick={(row) => {
            add(row);
            setChoice(null);
          }}
        />
      ) : null}
    </>
  );
}
