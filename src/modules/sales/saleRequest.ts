import type { Schemas } from '@/core/api';

import type { ChargedLine } from './cart';
import { QUANTITY_DECIMALS } from './cart';
import type { CreditTerms } from './creditTerms';
import type { Payment } from './payments';

/**
 * La venta como se guarda en el dispositivo y como la recibe la API al subir. Su
 * identificador va aparte: es el del registro.
 */
export type SaleBody = Omit<Schemas['SaleRequest'], 'id'>;

export interface SaleDraft {
  lines: readonly ChargedLine[];
  customerId: string | null;
  payments: readonly Payment[];
  /** El total que se mostró y se cobró. */
  total: string;
  /** Cuándo se cobró, según el reloj del dispositivo. */
  occurredAt: Date;
  /** El plazo de lo que se va a crédito. Solo lo lleva la venta con un pago a crédito. */
  creditTerms?: CreditTerms;
}

/**
 * La venta lista para guardarse. Lleva lo que se cobró: el precio y el descuento
 * de cada partida, la hora y el total. La API registra la venta con ese precio y
 * ese descuento, calcula los impuestos con su catálogo y, si su total no es el
 * que se cobró, no la registra: nunca queda una venta por un importe distinto
 * del que pagó el cliente.
 */
export function buildSaleBody({
  lines,
  customerId,
  payments,
  total,
  occurredAt,
  creditTerms,
}: SaleDraft): SaleBody {
  return {
    customer_id: customerId,
    occurred_at: occurredAt.toISOString(),
    expected_total: total,
    lines: lines.map((line) => ({
      variant_id: line.variantId,
      quantity: line.quantity.toFixed(QUANTITY_DECIMALS),
      unit_price: line.unitPrice,
      // Siempre va, aunque sea cero: sin él la API aplicaría el descuento que tenga hoy el cliente.
      discount: line.discount,
    })),
    payments: payments.map((payment) => ({
      payment_method: payment.methodId,
      amount: payment.amount,
      reference: payment.reference.trim() || null,
    })),
    ...(creditTerms ? { credit_terms: creditTerms } : {}),
  };
}
