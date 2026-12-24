/**
 * Los pagos de una venta, con las reglas de `modules/sales/services.py` de
 * companion-api: lo pagado cubre el total y solo el efectivo da cambio. La API
 * las vuelve a aplicar al registrar; aquí se aplican antes, para no enviar un
 * cobro que va a rechazar. Todo se calcula en centavos enteros.
 */

import { amountCents, centsText } from './saleTotals';

/** Tipos del catálogo fijo `cat_tipo_metodo_pago` que cambian cómo se cobra. */
export const PAYMENT_TYPE_CASH = 1;
export const PAYMENT_TYPE_CREDIT = 5;

/** Límites que pone la API a una venta. */
export const MAX_PAYMENTS = 10;
export const REFERENCE_MAX = 80;
const MIN_PAYMENT_CENTS = 1n;

/** Billetes en circulación, en pesos: lo que una persona suele entregar al pagar. */
const CASH_BILLS = [20n, 50n, 100n, 200n, 500n, 1000n];
const MAX_SUGGESTIONS = 4;
const CENTS_PER_UNIT = 100n;
const NO_AMOUNT = '0.00';

/** Una forma de pago activa del negocio, como está en el dispositivo. */
export interface PaymentMethod {
  id: string;
  name: string;
  typeId: number;
}

/** Un pago listo para revisarse y enviarse. El importe es texto decimal, como en la API. */
export interface Payment {
  methodId: string;
  typeId: number;
  amount: string;
  reference: string;
}

export type PaymentProblem =
  /** No hay ningún pago. */
  | 'none'
  | 'tooMany'
  /** Algún pago es menor de un centavo. */
  | 'belowMinimum'
  | 'insufficient'
  /** Sobra dinero que no entró en efectivo: de eso no se puede dar cambio. */
  | 'changeNotFromCash';

export interface PaymentCheck {
  paid: string;
  /** Lo que falta para cubrir el total. */
  missing: string;
  change: string;
  /** Por qué la API rechazaría estos pagos, o `null` si los aceptaría. */
  problem: PaymentProblem | null;
}

/** Las formas de pago con que se cobra en mostrador: el crédito tiene su propio flujo. */
export function chargeable(methods: readonly PaymentMethod[]): PaymentMethod[] {
  return methods
    .filter((method) => method.typeId !== PAYMENT_TYPE_CREDIT)
    .sort(
      (left, right) =>
        // El efectivo va primero: es con lo que más se cobra.
        Number(right.typeId === PAYMENT_TYPE_CASH) - Number(left.typeId === PAYMENT_TYPE_CASH) ||
        left.name.localeCompare(right.name),
    );
}

function sum(payments: readonly Payment[]): bigint {
  return payments.reduce((total, payment) => total + amountCents(payment.amount), 0n);
}

/** Cuánto se pagó, cuánto falta o sobra y si la API aceptaría esos pagos. */
export function checkPayments(total: string, payments: readonly Payment[]): PaymentCheck {
  const totalCents = amountCents(total);
  const paid = sum(payments);
  const cash = sum(payments.filter((payment) => payment.typeId === PAYMENT_TYPE_CASH));
  const covered = paid >= totalCents;
  const change = covered ? paid - totalCents : 0n;
  let problem: PaymentProblem | null = null;
  if (payments.length === 0) {
    problem = 'none';
  } else if (payments.length > MAX_PAYMENTS) {
    problem = 'tooMany';
  } else if (payments.some((payment) => amountCents(payment.amount) < MIN_PAYMENT_CENTS)) {
    problem = 'belowMinimum';
  } else if (!covered) {
    problem = 'insufficient';
  } else if (change > cash) {
    problem = 'changeNotFromCash';
  }
  return {
    paid: centsText(paid),
    missing: covered ? NO_AMOUNT : centsText(totalCents - paid),
    change: centsText(change),
    problem,
  };
}

/**
 * Importes mayores que el total que se pueden recibir con billetes: el
 * siguiente múltiplo de cada billete, de menor a mayor.
 */
export function cashSuggestions(total: string): string[] {
  const totalCents = amountCents(total);
  const next = CASH_BILLS.map((bill) => {
    const billCents = bill * CENTS_PER_UNIT;
    return ((totalCents + billCents - 1n) / billCents) * billCents;
  }).filter((amount) => amount > totalCents);
  return [...new Set(next)]
    .sort((left, right) => (left < right ? -1 : 1))
    .slice(0, MAX_SUGGESTIONS)
    .map(centsText);
}
