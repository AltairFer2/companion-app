import type { Schemas } from '@/core/api';
import { formatDateTime, formatDecimal, formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
import { SYNC_FILTER, SYNC_PENDING, SYNC_REJECTED } from '@/core/sync';
import type { ColumnConfig, ResourceRow } from '@/resources';
import { defineResource, defineSection } from '@/resources';
import type { Tone } from '@/ui';

import { catalogModule, products } from '../catalog';
import { QUANTITY_DECIMALS } from './cart';
import { LOCAL_SALES, SALES_PATH } from './saleData';
import type { SaleDelivery } from './saleDeliveries';
import { canResend, deliveriesSection, resendTicket } from './saleDeliveries';
import { SALE_PERMISSION } from './SaleScreen';
import { shownSubtotal } from './saleTotals';

/**
 * El historial de ventas: lista, detalle, envíos del ticket y cancelación. Se lee del dispositivo,
 * así que se consulta sin conexión y muestra también lo que se cobró aquí y
 * todavía no sube. Cancelar no pasa por la cola: es una operación de la API y
 * pide conexión.
 */

const VIEW_PERMISSION = 'ventas.venta.ver';
const CANCEL_PERMISSION = 'ventas.venta.cancelar';

/** Estados de `cat_estado_venta`, por su id. */
const SALE_COMPLETED = 1;
const SALE_CANCELLED = 2;

/** Largo máximo del motivo, el mismo que valida la API. */
const REASON_MAX = 200;

type Sale = Schemas['Sale'];
type SaleLine = Schemas['SaleLine'];
type SalePayment = Schemas['SalePayment'];
type OrNull<Fields> = { [Field in keyof Fields]: Fields[Field] | null };

/** Lo que pone el servidor en la partida falta (`null`) mientras la venta no baja de él. */
export type SaleRecordLine = Pick<SaleLine, 'id' | 'variant_id' | 'quantity'> &
  OrNull<Required<Pick<SaleLine, 'unit_price' | 'discount' | 'description' | 'tax' | 'total'>>>;

export type SaleRecordPayment = Pick<SalePayment, 'id' | 'payment_method' | 'amount'> & {
  reference: string | null;
  /** El nombre de la forma de pago, si sigue en el dispositivo. */
  method_name: string | null;
};

/**
 * La venta como está en el dispositivo. Lo que pone el servidor (folio, estado,
 * desglose, cancelación) falta mientras la venta no baja de él. El total vive en
 * `expected_total`: al cobrar guarda el que se cobró y al bajar trae el del servidor.
 */
export type SaleRecord = ResourceRow &
  OrNull<
    Pick<
      Sale,
      | 'folio'
      | 'state_id'
      | 'subtotal'
      | 'discount_total'
      | 'tax_total'
      | 'paid_total'
      | 'change'
      | 'cancelled_at'
      | 'cancellation_reason'
    >
  > & {
    customer_id: string | null;
    customer_name: string | null;
    occurred_at: string;
    expected_total: string;
    /** La API la rechazó y nadie la ha atendido. */
    is_rejected?: boolean;
    lines: SaleRecordLine[];
    payments: SaleRecordPayment[];
    /** Falta si la venta se le pidió a la API: solo el dispositivo las trae juntas. */
    deliveries?: SaleDelivery[];
  };

/** Cómo está una venta para quien la consulta. */
export type SaleStatus = 'completed' | 'cancelled' | 'pending' | 'rejected';

const STATUSES: readonly SaleStatus[] = ['completed', 'cancelled', 'pending', 'rejected'];

/** Ya bajó del servidor: trae la versión, que solo pone la API. */
function isUploaded(sale: Pick<SaleRecord, 'version'>): boolean {
  return typeof sale.version === 'number';
}

/**
 * El estado que se muestra. Una venta cobrada aquí no tiene estado del servidor
 * hasta que sube: mientras, está por subir o, si la API la rechazó, sin registrar.
 */
export function saleStatus(
  sale: Pick<SaleRecord, 'version' | 'state_id' | 'is_rejected'>,
): SaleStatus {
  if (sale.is_rejected) {
    return 'rejected';
  }
  if (!isUploaded(sale)) {
    return 'pending';
  }
  return sale.state_id === SALE_CANCELLED ? 'cancelled' : 'completed';
}

const STATUS_TEXT: Record<SaleStatus, string> = {
  completed: t('sales.history.completed'),
  cancelled: t('sales.history.cancelledState'),
  pending: t('sales.history.pending'),
  rejected: t('sales.history.rejected'),
};

const STATUS_TONE: Record<SaleStatus, Tone> = {
  completed: 'success',
  cancelled: 'neutral',
  pending: 'warning',
  rejected: 'danger',
};

/** Cómo pide el dispositivo cada estado: los del servidor son una columna; los otros, si ya subió. */
const STATUS_QUERY: Record<SaleStatus, Readonly<Record<string, string>>> = {
  completed: { state_id: String(SALE_COMPLETED) },
  cancelled: { state_id: String(SALE_CANCELLED) },
  pending: { [SYNC_FILTER]: SYNC_PENDING },
  rejected: { [SYNC_FILTER]: SYNC_REJECTED },
};

function folioText(sale: SaleRecord): string {
  return sale.folio ?? t('sales.history.folioPending');
}

/**
 * El subtotal antes del descuento, como en el carrito. `null` mientras el
 * servidor no entrega el desglose.
 */
export function saleSubtotal(sale: Pick<SaleRecord, 'subtotal' | 'discount_total'>): string | null {
  return sale.subtotal === null || sale.discount_total === null
    ? null
    : shownSubtotal(sale.subtotal, sale.discount_total);
}

const statusColumn: ColumnConfig<SaleRecord> = {
  key: 'state',
  title: t('sales.history.state'),
  value: (sale) => STATUS_TEXT[saleStatus(sale)],
  tone: (sale) => STATUS_TONE[saleStatus(sale)],
};

const dateColumn: ColumnConfig<SaleRecord> = {
  key: 'occurred_at',
  title: t('sales.history.date'),
  value: (sale) => formatDateTime(sale.occurred_at),
};

const customerColumn: ColumnConfig<SaleRecord> = {
  key: 'customer',
  title: t('sales.pos.customer'),
  // Sin cliente es venta al público; con uno que ya no está en el dispositivo no se inventa.
  value: (sale) =>
    sale.customer_id === null ? t('sales.history.noCustomer') : (sale.customer_name ?? ''),
  hideOnCompact: true,
};

const totalColumn: ColumnConfig<SaleRecord> = {
  key: 'total',
  title: t('sales.pos.total'),
  value: (sale) => formatMoney(sale.expected_total),
  align: 'right',
};

/** Un dato del desglose que pone el servidor: se muestra cuando la venta ya bajó de él. */
function breakdownColumn(
  key: string,
  title: string,
  amount: (sale: SaleRecord) => string | null,
): ColumnConfig<SaleRecord> {
  return { key, title, value: (sale) => formatMoney(amount(sale)), visible: isUploaded };
}

const isCancelled = (sale: SaleRecord) => saleStatus(sale) === 'cancelled';

const details: ColumnConfig<SaleRecord>[] = [
  statusColumn,
  dateColumn,
  { ...customerColumn, hideOnCompact: false },
  breakdownColumn('subtotal', t('sales.pos.subtotal'), saleSubtotal),
  breakdownColumn('discount', t('sales.pos.discount'), (sale) => sale.discount_total),
  breakdownColumn('tax', t('sales.pos.tax'), (sale) => sale.tax_total),
  totalColumn,
  breakdownColumn('paid', t('sales.charge.paid'), (sale) => sale.paid_total),
  breakdownColumn('change', t('sales.charge.change'), (sale) => sale.change),
  {
    key: 'cancelled_at',
    title: t('sales.history.cancelledAt'),
    value: (sale) => formatDateTime(sale.cancelled_at),
    visible: isCancelled,
  },
  {
    key: 'cancellation_reason',
    title: t('sales.history.cancellationReason'),
    value: (sale) => sale.cancellation_reason ?? '',
    visible: isCancelled,
  },
  {
    key: 'pending_note',
    title: t('sales.history.breakdown'),
    value: () => t('sales.history.breakdownOnUpload'),
    visible: (sale) => saleStatus(sale) === 'pending',
  },
  {
    key: 'rejected_note',
    title: t('sales.history.rejected'),
    value: () => t('sales.history.rejectedNote'),
    visible: (sale) => saleStatus(sale) === 'rejected',
  },
];

const lines = defineSection<SaleRecord, SaleRecordLine>({
  key: 'lines',
  title: t('sales.history.lines'),
  items: (sale) => sale.lines,
  itemKey: (line) => line.id,
  emptyText: t('sales.history.linesEmpty'),
  columns: [
    {
      key: 'description',
      title: t('sales.history.description'),
      // La descripción la pone el servidor al registrar la venta.
      value: (line) => line.description ?? t('sales.history.onUpload'),
    },
    {
      key: 'quantity',
      title: t('sales.pos.quantity'),
      value: (line) => formatDecimal(line.quantity, QUANTITY_DECIMALS),
      align: 'right',
    },
    {
      key: 'unit_price',
      title: t('sales.pos.price'),
      value: (line) => formatMoney(line.unit_price),
      align: 'right',
    },
    {
      key: 'discount',
      title: t('sales.pos.discount'),
      value: (line) => formatMoney(line.discount),
      align: 'right',
      hideOnCompact: true,
    },
    {
      key: 'total',
      title: t('sales.charge.amount'),
      value: (line) =>
        line.total === null ? t('sales.history.onUpload') : formatMoney(line.total),
      align: 'right',
    },
  ],
});

const payments = defineSection<SaleRecord, SaleRecordPayment>({
  key: 'payments',
  title: t('sales.history.payments'),
  items: (sale) => sale.payments,
  itemKey: (payment) => payment.id,
  emptyText: t('sales.history.paymentsEmpty'),
  columns: [
    {
      key: 'method',
      title: t('sales.charge.method'),
      value: (payment) => payment.method_name ?? t('sales.unattended.unknownMethod'),
    },
    {
      key: 'amount',
      title: t('sales.charge.amount'),
      value: (payment) => formatMoney(payment.amount),
      align: 'right',
    },
    {
      key: 'reference',
      title: t('sales.charge.reference'),
      value: (payment) => payment.reference ?? '',
      hideOnCompact: true,
    },
  ],
});

export const saleHistory = defineResource<SaleRecord>({
  key: 'history',
  path: SALES_PATH,
  local: LOCAL_SALES,
  icon: 'receipt-text-outline',
  title: t('sales.history.title'),
  singular: t('sales.history.singular'),
  // Una venta no se captura en un formulario ni se edita: se cobra en Productos.
  permissions: { view: VIEW_PERMISSION },
  fields: [],
  describe: folioText,
  searchPlaceholder: t('sales.history.search'),
  filter: {
    param: 'status',
    label: t('sales.history.state'),
    options: {
      kind: 'static',
      options: STATUSES.map((status) => ({ value: status, label: STATUS_TEXT[status] })),
    },
    query: (status) => STATUS_QUERY[status as SaleStatus] ?? {},
  },
  columns: [
    { key: 'folio', title: t('sales.charge.folio'), value: folioText },
    dateColumn,
    customerColumn,
    totalColumn,
    statusColumn,
  ],
  details,
  sections: [deliveriesSection, lines, payments],
  links: [
    {
      // La constancia de lo que la API rechazó se atiende donde se vende.
      key: 'unattended',
      label: t('sales.unattended.title'),
      icon: 'alert-circle-outline',
      permission: SALE_PERMISSION,
      href: () => `/${catalogModule.key}/${products.key}`,
      available: (sale) => saleStatus(sale) === 'rejected',
    },
  ],
  actions: [
    {
      ...resendTicket,
      available: (sale) => saleStatus(sale) === 'completed' && canResend(sale),
    },
    {
      key: 'cancel',
      label: t('sales.history.cancel'),
      icon: 'close-circle-outline',
      permission: CANCEL_PERMISSION,
      variant: 'danger',
      // Solo lo que el servidor ya registró y sigue vigente: lo demás no existe allá.
      available: (sale) => saleStatus(sale) === 'completed',
      doneMessage: t('sales.history.cancelDone'),
      fields: [
        {
          name: 'reason',
          label: t('sales.history.reason'),
          type: 'text',
          required: true,
          maxLength: REASON_MAX,
          helpText: t('sales.history.reasonHelp'),
        },
      ],
    },
  ],
});
