import type { Schemas } from '@/core/api';
import { formatDateTime } from '@/core/format';
import { t } from '@/core/i18n';
import type { ResourceActionConfig, ResourceRow } from '@/resources';
import { defineSection } from '@/resources';
import type { Tone } from '@/ui';

import { DELIVERIES_TABLE } from './saleData';

/**
 * Los envíos por WhatsApp del ticket de una venta: qué pasó con cada uno y el
 * reenvío a mano. El estado se lee del dispositivo, así que se ve sin conexión;
 * reenviar es una operación de la API.
 */

const VIEW_PERMISSION = 'mensajeria.envio.ver';
const RESEND_PERMISSION = 'mensajeria.ticket.enviar';

/** Estados de `cat_estado_envio`, por su id. */
const DELIVERY_PENDING = 1;
const DELIVERY_SENT = 2;
const DELIVERY_FAILED = 3;

type TicketDelivery = Schemas['TicketDelivery'];

/** Un envío como está en el dispositivo. El error técnico no se baja ni se muestra. */
export type SaleDelivery = Pick<
  TicketDelivery,
  'id' | 'created_at' | 'state_id' | 'is_manual' | 'is_simulated' | 'sent_at'
> & {
  /** Los nombres, si sus catálogos ya bajaron al dispositivo. */
  state_name: string | null;
  omission_reason: string | null;
};

/** Lo que estos envíos necesitan saber de su venta. */
export interface DeliveredSale extends ResourceRow {
  customer_id: string | null;
  /** Falta cuando la venta se le pidió a la API porque todavía no está en el dispositivo. */
  deliveries?: readonly SaleDelivery[];
}

function isSimulated(delivery: SaleDelivery): boolean {
  return delivery.state_id === DELIVERY_SENT && delivery.is_simulated;
}

function stateText(delivery: SaleDelivery): string {
  // Un envío simulado no le llegó a nadie: no puede leerse como enviado.
  return isSimulated(delivery)
    ? t('sales.ticket.simulated')
    : (delivery.state_name ?? t('common.emptyValue'));
}

const STATE_TONE: Readonly<Record<number, Tone>> = {
  [DELIVERY_PENDING]: 'warning',
  [DELIVERY_SENT]: 'success',
  [DELIVERY_FAILED]: 'danger',
};

function stateTone(delivery: SaleDelivery): Tone {
  return isSimulated(delivery) ? 'info' : (STATE_TONE[delivery.state_id] ?? 'neutral');
}

function newestFirst(deliveries: readonly SaleDelivery[] = []): readonly SaleDelivery[] {
  return [...deliveries].sort(
    (one, other) => Date.parse(other.created_at) - Date.parse(one.created_at),
  );
}

function emptyText(sale: DeliveredSale): string {
  if (sale.customer_id === null) {
    return t('sales.ticket.noCustomer');
  }
  if (typeof sale.version !== 'number') {
    return t('sales.ticket.onUpload');
  }
  return sale.deliveries ? t('sales.ticket.empty') : t('sales.ticket.onSync');
}

export const deliveriesSection = defineSection<DeliveredSale, SaleDelivery>({
  key: 'deliveries',
  title: t('sales.ticket.title'),
  permission: VIEW_PERMISSION,
  items: (sale) => newestFirst(sale.deliveries),
  itemKey: (delivery) => delivery.id ?? delivery.created_at,
  emptyText,
  columns: [
    { key: 'state', title: t('sales.ticket.state'), value: stateText, tone: stateTone },
    {
      key: 'date',
      title: t('sales.ticket.date'),
      value: (delivery) => formatDateTime(delivery.sent_at ?? delivery.created_at),
    },
    {
      key: 'kind',
      title: t('sales.ticket.kind'),
      value: (delivery) =>
        delivery.is_manual ? t('sales.ticket.manual') : t('sales.ticket.automatic'),
    },
    {
      key: 'reason',
      title: t('sales.ticket.reason'),
      value: (delivery) => delivery.omission_reason ?? '',
    },
  ],
});

/** Hay a quién mandarlo y no hay otro envío en camino. Lo demás lo decide la API al pedirlo. */
export function canResend(sale: DeliveredSale): boolean {
  return (
    sale.customer_id !== null &&
    sale.deliveries !== undefined &&
    sale.deliveries.every((delivery) => delivery.state_id !== DELIVERY_PENDING)
  );
}

export const resendTicket: ResourceActionConfig<DeliveredSale> = {
  key: 'resend-ticket',
  label: t('sales.ticket.resend'),
  icon: 'send-outline',
  permission: RESEND_PERMISSION,
  available: canResend,
  fields: [],
  message: t('sales.ticket.resendMessage'),
  doneMessage: t('sales.ticket.resendDone'),
  creates: {
    path: '/ticket-deliveries/',
    body: (saleId) => ({ sale_id: saleId }),
    table: DELIVERIES_TABLE,
  },
};
