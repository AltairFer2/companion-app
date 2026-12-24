import type { Schemas } from '@/core/api';

import type { CartLine } from './cart';
import { QUANTITY_DECIMALS } from './cart';
import type { Payment } from './payments';

/** La venta como la recibe la API. */
export type SaleRequest = Schemas['SaleRequest'];

export interface SaleDraft {
  /** Lo genera el dispositivo: reenviar la misma venta no la duplica. */
  id: string;
  lines: readonly CartLine[];
  customerId: string | null;
  payments: readonly Payment[];
}

/**
 * La venta lista para enviarse. Lleva qué se vende, a quién y con qué se paga;
 * el precio, los impuestos y el descuento los pone la API con su catálogo.
 * No depende de cómo se envía: es la misma carga con y sin conexión.
 */
export function buildSaleRequest({ id, lines, customerId, payments }: SaleDraft): SaleRequest {
  return {
    id,
    ...(customerId ? { customer_id: customerId } : {}),
    lines: lines.map((line) => ({
      variant_id: line.variantId,
      quantity: line.quantity.toFixed(QUANTITY_DECIMALS),
    })),
    payments: payments.map((payment) => {
      const reference = payment.reference.trim();
      return {
        payment_method: payment.methodId,
        amount: payment.amount,
        ...(reference ? { reference } : {}),
      };
    }),
  };
}
