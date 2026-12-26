import type { Dispatch } from 'react';
import { useEffect, useRef, useState } from 'react';

import type { Schemas } from '@/core/api';
import { useSessionDevice } from '@/core/auth';
import { catalogRow, useCatalogs } from '@/core/catalogs';
import { formatDecimal, formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import { useSaleMode } from '@/core/settings';
import { useSyncStatus } from '@/core/sync';
import { ResourceListScreen, useFieldOptions } from '@/resources';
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
} from '@/ui';

import { products } from '../catalog';
import { customers } from '../customers';
import type { CartAction, CartLine, CartRow, CartSummary, MissingData } from './cart';
import {
  chargedLines,
  MAX_QUANTITY,
  MIN_QUANTITY,
  QUANTITY_DECIMALS,
  summarizeCart,
  variantDescription,
} from './cart';
import { ChargeDialog } from './ChargeDialog';
import { DeviceSetupDialog } from './DeviceSetupDialog';
import type { PaymentMethod } from './payments';
import { chargeable } from './payments';
import {
  useCodeLookup,
  useCustomerRate,
  usePaymentMethods,
  usePricesIncludeTax,
  useSaleProducts,
  useSalesToUpload,
  useUnattendedSales,
} from './saleData';
import { useSaleNotice } from './saleNotice';
import { useCurrentSale } from './SaleProvider';
import { amountCents } from './saleTotals';
import { UnattendedSalesDialog } from './UnattendedSalesDialog';

/** El permiso que la API pide para registrar una venta. */
export const SALE_PERMISSION = 'ventas.venta.crear';
/** El permiso que la API pide para enrolar un dispositivo. */
const DEVICE_PERMISSION = 'acceso.dispositivo.crear';
/** El permiso que la API pide para consultar lo que debe un cliente. */
const CREDIT_PERMISSION = 'finanzas.credito.ver';

const NO_TOTAL = '0.00';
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

interface CustomerPlaceProps extends CustomerFieldProps {
  /** Venta rápida: el cliente, que es opcional, espera plegado a que alguien lo pida. */
  quick: boolean;
}

/** El cliente de la venta: a la vista o, vendiendo rápido, tras «Agregar cliente». */
function CustomerPlace({ quick, value, onChange }: CustomerPlaceProps) {
  const [adding, setAdding] = useState(false);
  const [previous, setPrevious] = useState(value);
  if (previous !== value) {
    setPrevious(value);
    if (value === null) {
      // Sin cliente, sea porque se quitó o porque la venta ya se cobró, se pliega otra vez.
      setAdding(false);
    }
  }
  if (quick && value === null && !adding) {
    return (
      <Row>
        <Button
          icon="account-plus-outline"
          label={t('sales.pos.addCustomer')}
          onPress={() => setAdding(true)}
          size="sm"
          testID="sale-add-customer"
          variant="ghost"
        />
      </Row>
    );
  }
  return <CustomerField onChange={onChange} value={value} />;
}

interface TotalsProps {
  summary: CartSummary;
}

function Totals({ summary }: TotalsProps) {
  const { totals } = summary;
  const amount = (value: string | undefined) =>
    value === undefined ? t('sales.pos.unconfirmed') : formatMoney(value);
  const lines: [string, string, string | undefined][] = [
    ['subtotal', t('sales.pos.subtotal'), totals?.subtotalBeforeDiscount],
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

/** Lo que impide cobrar. El dispositivo va aparte: su aviso trae cómo resolverlo. */
type ChargeBlock = 'device' | { message: string };

interface ChargeState {
  /** Las formas de pago con que se cobra aquí, o `undefined` mientras se leen. */
  methods: PaymentMethod[] | undefined;
  block: ChargeBlock | null;
}

/**
 * Si la venta en curso se puede cobrar ahora, y si no, por qué. La conexión no
 * cuenta: la venta se guarda en el dispositivo y sube después. El crédito, que
 * sí la necesita, lo dice en la ventana de cobro al elegirlo.
 */
function useChargeState(summary: CartSummary): ChargeState {
  const device = useSessionDevice();
  const can = usePermissions();
  const saved = usePaymentMethods();
  // Sin poder consultar la cuenta del cliente no se sabe si puede deber.
  const methods = saved ? chargeable(saved, { credit: can(CREDIT_PERMISSION) }) : undefined;
  const total = summary.totals?.total;
  let block: ChargeBlock | null = null;
  if (summary.rows.length === 0) {
    block = { message: t('sales.charge.blockedEmpty') };
  } else if (total === undefined) {
    block = { message: t('sales.charge.blockedUnconfirmed') };
  } else if (amountCents(total) === 0n) {
    block = { message: t('sales.charge.blockedZero') };
  } else if (!device) {
    block = 'device';
  } else if (methods?.length === 0) {
    block = { message: t('sales.charge.blockedMethods') };
  }
  return { methods, block };
}

interface ChargeAreaProps {
  charge: ChargeState;
  onCharge: () => void;
  onSetupDevice: () => void;
}

/** El botón de cobrar y, cuando no se puede, el motivo a la vista. */
function ChargeArea({ charge, onCharge, onSetupDevice }: ChargeAreaProps) {
  const can = usePermissions();
  const connected = useSyncStatus()?.connected ?? false;
  const { block } = charge;
  const canSetup = can(DEVICE_PERMISSION);
  // El dispositivo lo enrola la API: sin conexión se dice, y no se ofrece prepararlo.
  const offersSetup = canSetup && connected;
  const deviceMessage = canSetup
    ? connected
      ? t('sales.charge.needsSetup')
      : t('sales.charge.needsSetupOffline')
    : connected
      ? t('sales.charge.blockedDevice')
      : t('sales.charge.blockedDeviceOffline');
  return (
    <Stack gap="sm">
      {block === 'device' ? (
        <Banner
          actionLabel={offersSetup ? t('sales.device.setup') : undefined}
          message={deviceMessage}
          onAction={offersSetup ? onSetupDevice : undefined}
          testID="charge-device"
          tone="warning"
        />
      ) : null}
      <Button
        disabled={block !== null || !charge.methods}
        icon="cash-register"
        label={t('sales.charge.open')}
        onPress={onCharge}
        size="lg"
        testID="charge-open"
      />
      {block !== null && block !== 'device' ? (
        <Text size="sm" testID="charge-blocked" tone="muted">
          {block.message}
        </Text>
      ) : null}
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
  /** Si en este equipo se vende de la forma rápida. */
  quick: boolean;
}

/** El cliente y las partidas. Los totales van aparte, para que siempre queden a la vista. */
function Cart({ summary, quick }: CartProps) {
  const can = usePermissions();
  const unitOf = useUnits();
  const { dispatch, customerId, setCustomerId } = useCurrentSale();
  const [editing, setEditing] = useState<string | null>(null);
  const edited = summary.rows.find((row) => row.variantId === editing);

  return (
    <Stack gap="md">
      {can(customers.permissions.view) ? (
        <CustomerPlace onChange={setCustomerId} quick={quick} value={customerId} />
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

interface SaleNoticesProps {
  /** Abre las ventas por atender. */
  onAttend: () => void;
  /** Abre el historial de ventas. Sin él, la persona no puede consultarlo. */
  onOpenHistory?: () => void;
}

/**
 * Lo que quedó de las ventas ya cobradas: las que el servidor no registró, que
 * no se quitan de la vista hasta atenderlas, cuántas esperan subir y el acceso
 * al historial.
 */
function SaleNotices({ onAttend, onOpenHistory }: SaleNoticesProps) {
  const unattended = useUnattendedSales().length;
  const toUpload = useSalesToUpload();
  if (unattended === 0 && toUpload === 0 && !onOpenHistory) {
    return null;
  }
  return (
    <Stack gap="sm">
      {unattended > 0 ? (
        <Banner
          actionLabel={t('sales.unattended.open')}
          message={
            unattended === 1
              ? t('sales.unattended.bannerOne')
              : t('sales.unattended.banner', { count: unattended })
          }
          onAction={onAttend}
          testID="sales-unattended"
          tone="danger"
        />
      ) : null}
      {toUpload > 0 || onOpenHistory ? (
        <Row gap="sm" justify="between" wrap>
          {toUpload > 0 ? (
            <Text size="sm" testID="sales-to-upload" tone="muted">
              {t('sales.toUpload', { count: toUpload })}
            </Text>
          ) : null}
          {onOpenHistory ? (
            <Button
              icon="receipt-text-outline"
              label={t('sales.history.open')}
              onPress={onOpenHistory}
              size="sm"
              testID="sales-history-open"
              variant="ghost"
            />
          ) : null}
        </Row>
      ) : null}
    </Stack>
  );
}

interface CartPlaceProps extends CartProps, ChargeAreaProps, SaleNoticesProps {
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
function CartAside({
  summary,
  quick,
  onOpenScanner,
  onAttend,
  onOpenHistory,
  ...chargeArea
}: CartPlaceProps) {
  return (
    <Stack grow>
      <Row justify="between" padding="md">
        <Heading level={2}>{t('sales.pos.cart')}</Heading>
        {onOpenScanner ? <ScanButton onPress={onOpenScanner} /> : null}
      </Row>
      <Divider />
      <ScrollArea grow padding="md">
        <Cart quick={quick} summary={summary} />
      </ScrollArea>
      <Divider />
      <Stack gap="md" padding="md">
        <SaleNotices onAttend={onAttend} onOpenHistory={onOpenHistory} />
        <Totals summary={summary} />
        <ChargeArea {...chargeArea} />
      </Stack>
    </Stack>
  );
}

/**
 * Donde el carrito no cabe al costado: una barra que dice cuánto lleva y lo abre
 * encima. Vendiendo rápido, la barra también cobra, sin pasar por el carrito.
 */
function CartBar({
  summary,
  quick,
  onOpenScanner,
  onAttend,
  onOpenHistory,
  charge,
  onCharge,
  onSetupDevice,
}: CartPlaceProps) {
  const [open, setOpen] = useState(false);
  // Una ventana no se abre sobre otra: el carrito se cierra antes de cobrar.
  const leaving = (next: () => void) => () => {
    setOpen(false);
    next();
  };
  return (
    <>
      <Stack gap="sm">
        <SaleNotices onAttend={onAttend} onOpenHistory={onOpenHistory} />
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
        {/* Con el carrito abierto, cobrar está en su pie: no se ofrece dos veces. */}
        {quick && !open ? (
          <ChargeArea charge={charge} onCharge={onCharge} onSetupDevice={onSetupDevice} />
        ) : null}
      </Stack>
      <Modal
        footer={
          <Stack gap="md" grow>
            <Totals summary={summary} />
            <ChargeArea
              charge={charge}
              onCharge={leaving(onCharge)}
              onSetupDevice={leaving(onSetupDevice)}
            />
          </Stack>
        }
        onClose={() => setOpen(false)}
        title={t('sales.pos.cart')}
        visible={open}
      >
        <Cart quick={quick} summary={summary} />
      </Modal>
    </>
  );
}

export interface SaleScreenProps {
  /** Ruta de la lista de productos en la app. */
  basePath: string;
  /** Abre el historial de ventas. Sin él, la persona no puede consultarlo. */
  onOpenHistory?: () => void;
}

/**
 * Productos para quien puede vender: el mismo catálogo de mosaicos, donde tocar
 * un producto o leer su código lo agrega al carrito. Ver, crear, importar y
 * editar siguen aparte y con sus permisos. Cobrar guarda la venta en el
 * dispositivo, de donde sube sola: no pide conexión, pero sí que la sesión esté
 * ligada a un dispositivo enrolado, que es de quien salen los folios.
 */
export function SaleScreen({ basePath, onOpenHistory }: SaleScreenProps) {
  const fitsAside = useFitsAside();
  const notify = useSaleNotice();
  const quick = useSaleMode().mode === 'quick';
  const { lines, dispatch, customerId, view, setView, charging, setCharging } = useCurrentSale();
  const summary = useCartSummary(lines, customerId);
  const charge = useChargeState(summary);
  const [settingUp, setSettingUp] = useState(false);
  const [attending, setAttending] = useState(false);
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
      notify({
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

  /** Cuánto de ese producto va en el carrito, sumando sus presentaciones. */
  const inCart = (product: Product): string | undefined => {
    const pieces = lines
      .filter((line) => line.productId === product.id)
      .reduce((sum, line) => sum + line.quantity, 0);
    return pieces > 0 ? formatDecimal(pieces, QUANTITY_DECIMALS) : undefined;
  };

  const selectLabel = (product: Product) => {
    const key = sellableRows(product).length > 1 ? 'sales.pos.pick' : 'sales.pos.add';
    const count = quick ? inCart(product) : undefined;
    return [
      t(key, { name: product.name }),
      products.tiles?.subtitle?.(product),
      count === undefined ? undefined : t('sales.pos.inCart', { count }),
    ]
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

  // El lector de teclado no se escucha mientras hay una ventana abierta: se elige o se cobra.
  useKeyboardScanner(
    (code) => {
      void scan(code).then((notice) => {
        if (notice) {
          notify(notice);
        }
      });
    },
    choice === null && !charging && !settingUp && !attending,
  );

  const openScanner = CAMERA_SCANNER_SUPPORTED
    ? () => {
        setScanNotice(null);
        setScanning(true);
      }
    : undefined;

  const cart = {
    summary,
    quick,
    charge,
    onOpenScanner: openScanner,
    onCharge: () => setCharging(true),
    onSetupDevice: () => setSettingUp(true),
    onAttend: () => setAttending(true),
    onOpenHistory,
  };

  return (
    <>
      <ResourceListScreen
        aside={fitsAside ? <CartAside {...cart} /> : undefined}
        basePath={basePath}
        config={products}
        footer={fitsAside ? undefined : <CartBar {...cart} />}
        onChangeView={setView}
        // Vendiendo rápido, cada mosaico dice cuánto lleva: no hace falta abrir el carrito.
        select={{ label: selectLabel, onSelect: select, badge: quick ? inCart : undefined }}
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
      {charging ? (
        <ChargeDialog
          customerId={customerId}
          lines={chargedLines(summary.rows) ?? []}
          methods={charge.methods ?? []}
          onClose={() => setCharging(false)}
          quick={quick}
          // Ya cobrada, el carrito queda vacío y la ventana muestra lo que se cobró.
          total={summary.totals?.total ?? NO_TOTAL}
        />
      ) : null}
      {attending ? <UnattendedSalesDialog onClose={() => setAttending(false)} /> : null}
      {settingUp ? <DeviceSetupDialog onClose={() => setSettingUp(false)} /> : null}
    </>
  );
}
