import type { PaperWidth, Ticket, TicketLine } from '@/core/desktop';
import { formatDateTime, formatDecimal, formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
import { amountLines, PAPER_COLUMNS, separatorLine, textLines } from '@/core/printing';

import { QUANTITY_DECIMALS } from './cart';

/** Con cuántas letras del final de su identificador se reconoce una venta sin folio. */
const REFERENCE_LENGTH = 8;

export interface SaleTicketData {
  saleId: string;
  /** `null` mientras la venta no sube: el folio lo pone el servidor. */
  folio: string | null;
  occurredAt: string;
  business: string;
  branch: string | null;
  customer: string | null;
  lines: readonly {
    description: string;
    quantity: string;
    unitPrice: string;
    total: string;
  }[];
  /** Antes del descuento, como se le muestra a quien cobra. */
  subtotal: string;
  discount: string;
  tax: string;
  total: string;
  payments: readonly { method: string; amount: string }[];
  change: string;
}

/** Con qué reconocer en papel una venta que todavía no tiene folio. */
export function saleReference(saleId: string): string {
  return saleId.replaceAll('-', '').slice(-REFERENCE_LENGTH).toUpperCase();
}

const isZero = (amount: string) => Number(amount) === 0;

function folioLines({ folio, saleId }: SaleTicketData, columns: number): TicketLine[] {
  return folio === null
    ? [
        ...textLines(t('sales.print.folioPending'), columns, { bold: true }),
        ...textLines(t('sales.print.reference', { reference: saleReference(saleId) }), columns),
      ]
    : textLines(t('sales.print.folio', { folio }), columns, { bold: true });
}

/** El ticket de una venta, listo para la impresora. Es un comprobante interno, no fiscal. */
export function saleTicket(sale: SaleTicketData, width: PaperWidth): Ticket {
  const columns = PAPER_COLUMNS[width];
  const amount = (label: string, value: string) => amountLines(label, formatMoney(value), columns);
  /** Un importe que solo se imprime si lo hay. */
  const optional = (label: string, value: string) => (isZero(value) ? [] : amount(label, value));
  const breakdown = [
    ...optional(t('sales.pos.discount'), sale.discount),
    ...optional(t('sales.pos.tax'), sale.tax),
  ];

  return {
    width,
    lines: [
      ...textLines(sale.business, columns, { align: 'center', bold: true, tall: true }),
      ...textLines(sale.branch ?? '', columns, { align: 'center' }),
      separatorLine(columns),
      ...folioLines(sale, columns),
      ...textLines(formatDateTime(sale.occurredAt), columns),
      ...(sale.customer === null
        ? []
        : textLines(t('sales.print.customer', { customer: sale.customer }), columns)),
      separatorLine(columns),
      ...sale.lines.flatMap((line) => [
        ...textLines(line.description, columns),
        ...amountLines(
          `${formatDecimal(line.quantity, QUANTITY_DECIMALS)} x ${formatMoney(line.unitPrice)}`,
          formatMoney(line.total),
          columns,
        ),
      ]),
      separatorLine(columns),
      // Sin descuento ni impuestos, el subtotal repetiría el total.
      ...(breakdown.length > 0 ? amount(t('sales.pos.subtotal'), sale.subtotal) : []),
      ...breakdown,
      ...amountLines(t('sales.pos.total'), formatMoney(sale.total), columns, {
        bold: true,
        tall: true,
      }),
      ...sale.payments.flatMap((payment) => amount(payment.method, payment.amount)),
      ...optional(t('sales.charge.change'), sale.change),
      separatorLine(columns),
      ...textLines(t('sales.print.thanks'), columns, { align: 'center' }),
    ],
  };
}
