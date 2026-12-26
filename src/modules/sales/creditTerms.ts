/**
 * El crédito de una venta, con las reglas de `modules/finance/services.py` de
 * companion-api: el interés es fijo, un porcentaje de lo financiado; los pagos
 * se reparten hacia abajo y el último absorbe los centavos; el límite es lo más
 * que el cliente puede deber, y lo que debe lleva el interés. La API lo vuelve a
 * calcular al registrar la venta; aquí se calcula antes, para que la persona
 * vea lo que va a deber el cliente. Todo en centavos enteros.
 */

import type { Schemas } from '@/core/api';
import { CREDIT_TERM_DEADLINE, CREDIT_TERM_PAYMENTS } from '@/core/catalogs';
import { typedDateToApi } from '@/resources';

import { amountCents, centsText } from './saleTotals';

/** Catálogo fijo `payment_frequencies` (`cat_frecuencia_pago`). */
export const FREQUENCY_WEEKLY = 1;
export const FREQUENCY_BIWEEKLY = 2;
export const FREQUENCY_MONTHLY = 3;
/** Días entre un pago y el siguiente. El mensual no va por días: conserva el día del mes. */
const FREQUENCY_DAYS: Readonly<Record<number, number>> = {
  [FREQUENCY_WEEKLY]: 7,
  [FREQUENCY_BIWEEKLY]: 15,
};

/** Límites que pone la API a un crédito. */
export const MAX_CREDIT_PAYMENTS = 60;
export const MIN_CREDIT_RATE = 2;
export const MAX_CREDIT_RATE = 30;

/** Una tasa en centésimas de punto por un importe en centavos, entre esto, da centavos. */
const RATE_SCALE = 10_000n;
const MIN_RATE_HUNDREDTHS = BigInt(MIN_CREDIT_RATE * 100);
const MAX_RATE_HUNDREDTHS = BigInt(MAX_CREDIT_RATE * 100);
const MONTHS_PER_YEAR = 12;
const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** El plazo como lo recibe la API dentro de la venta. */
export type CreditTerms = Schemas['SaleCreditTermsRequest'];
type CreditAccount = Schemas['CreditAccount'];

/** El plazo como se captura: puede estar a medias. */
export interface TermsDraft {
  termTypeId: number;
  numberOfPayments: number | null;
  frequencyId: number | null;
  /** La fecha límite como se escribe: dd/mm/aaaa. */
  deadline: string;
}

/** Por qué la API rechazaría el crédito tal como está capturado. */
export type TermsProblem =
  /** Falta el número de pagos o no va de 1 a 60. */
  | 'payments'
  | 'frequency'
  /** La fecha límite no es una fecha que exista. */
  | 'deadline'
  /** La fecha límite es anterior al día de la venta. */
  | 'deadlinePast'
  /** Tantos pagos que cada uno sería de menos de un centavo. */
  | 'paymentTooSmall'
  /** La tasa no es 0 ni va de 2 a 30. */
  | 'rate';

export interface ScheduledPayment {
  number: number;
  /** Fecha de la API: aaaa-mm-dd. */
  dueDate: string;
  amount: string;
}

/** Lo que el cliente va a deber por esta venta, y el plazo que viaja con ella. */
export interface CreditQuote {
  financed: string;
  rate: string;
  interest: string;
  /** Lo financiado más el interés: lo que se suma a la deuda del cliente. */
  total: string;
  schedule: ScheduledPayment[];
  terms: CreditTerms;
}

export interface QuoteInput {
  /** Lo que se va a crédito. */
  financed: string;
  /** La tasa que se aplica, en porcentaje. */
  rate: string;
  /**
   * Si la tasa viaja con la venta. Solo la manda quien puede configurar el
   * crédito del cliente; sin ella la API aplica la que el cliente tiene.
   */
  sendsRate: boolean;
  draft: TermsDraft;
  /** El día de la venta: aaaa-mm-dd. */
  start: string;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** El día que es en el dispositivo, como fecha de la API. */
export function localDate(moment: Date): string {
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
}

function isoOf(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** La fecha sin hora, en UTC, para sumarle días sin que la mueva la zona horaria. */
function parseIso(iso: string): Date {
  const [, year, month, day] = ISO_DATE.exec(iso) ?? [];
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
}

function addDays(start: string, days: number): string {
  return isoOf(new Date(parseIso(start).getTime() + days * MS_PER_DAY));
}

/** `_add_months`: la misma fecha, `months` meses después; si el mes es más corto, su último día. */
function addMonths(start: string, months: number): string {
  const from = parseIso(start);
  const monthIndex = from.getUTCMonth() + months;
  const year = from.getUTCFullYear() + Math.floor(monthIndex / MONTHS_PER_YEAR);
  const month = monthIndex % MONTHS_PER_YEAR;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoOf(new Date(Date.UTC(year, month, Math.min(from.getUTCDate(), lastDay))));
}

function dueDate(start: string, frequencyId: number, number: number): string {
  return frequencyId === FREQUENCY_MONTHLY
    ? addMonths(start, number)
    : addDays(start, (FREQUENCY_DAYS[frequencyId] ?? 0) * number);
}

/** `interest_for`: un porcentaje de lo financiado, al centavo; la mitad sube. */
export function interestFor(amount: string, rate: string): string {
  const product = amountCents(amount) * amountCents(rate);
  return centsText((2n * product + RATE_SCALE) / (2n * RATE_SCALE));
}

/** `validate_rate`: 0 si el crédito no lleva tasa; si la lleva, de 2 % a 30 %. */
export function isValidRate(rate: string): boolean {
  const hundredths = amountCents(rate);
  return (
    hundredths === 0n || (hundredths >= MIN_RATE_HUNDREDTHS && hundredths <= MAX_RATE_HUNDREDTHS)
  );
}

/**
 * `schedule_for`: número, fecha y monto de cada pago, o por qué ese plazo no
 * vale. El último pago absorbe los centavos del reparto.
 */
export function scheduleFor(
  total: string,
  start: string,
  draft: TermsDraft,
): ScheduledPayment[] | TermsProblem {
  if (draft.termTypeId === CREDIT_TERM_DEADLINE) {
    const deadline = typedDateToApi(draft.deadline);
    if (deadline === null) {
      return 'deadline';
    }
    // Las dos son aaaa-mm-dd: comparar el texto es comparar la fecha.
    return deadline < start ? 'deadlinePast' : [{ number: 1, dueDate: deadline, amount: total }];
  }
  const { numberOfPayments: count, frequencyId } = draft;
  if (count === null || !Number.isInteger(count) || count < 1 || count > MAX_CREDIT_PAYMENTS) {
    return 'payments';
  }
  if (
    frequencyId !== FREQUENCY_WEEKLY &&
    frequencyId !== FREQUENCY_BIWEEKLY &&
    frequencyId !== FREQUENCY_MONTHLY
  ) {
    return 'frequency';
  }
  const totalCents = amountCents(total);
  const each = totalCents / BigInt(count);
  if (each < 1n) {
    return 'paymentTooSmall';
  }
  const last = totalCents - each * BigInt(count - 1);
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    dueDate: dueDate(start, frequencyId, index + 1),
    amount: centsText(index === count - 1 ? last : each),
  }));
}

function termsOf(draft: TermsDraft, schedule: readonly ScheduledPayment[]): CreditTerms {
  return draft.termTypeId === CREDIT_TERM_DEADLINE
    ? { term_type_id: CREDIT_TERM_DEADLINE, deadline: schedule[0]?.dueDate }
    : {
        term_type_id: CREDIT_TERM_PAYMENTS,
        number_of_payments: draft.numberOfPayments,
        frequency_id: draft.frequencyId,
      };
}

/**
 * El crédito de la venta con su interés, su calendario y el plazo que viaja, o
 * por qué todavía no se puede otorgar.
 */
export function quoteCredit({
  financed,
  rate,
  sendsRate,
  draft,
  start,
}: QuoteInput): CreditQuote | TermsProblem {
  if (!isValidRate(rate)) {
    return 'rate';
  }
  const appliedRate = centsText(amountCents(rate));
  const interest = interestFor(financed, appliedRate);
  const total = centsText(amountCents(financed) + amountCents(interest));
  const schedule = scheduleFor(total, start, draft);
  if (typeof schedule === 'string') {
    return schedule;
  }
  const terms = termsOf(draft, schedule);
  return {
    financed,
    rate: appliedRate,
    interest,
    total,
    schedule,
    terms: sendsRate ? { ...terms, rate: appliedRate } : terms,
  };
}

export interface LimitCheck {
  /** El crédito nuevo, con su interés, dejaría al cliente debiendo más que su límite. */
  exceeded: boolean;
  /** Lo que el cliente todavía puede deber, o `null` si no tiene límite. */
  available: string | null;
}

/**
 * `_ensure_within_limit`: lo que el cliente ya debe más el crédito nuevo con su
 * interés no pasa de su límite. Un límite de 0 es no tener límite.
 */
export function checkCreditLimit(
  account: Pick<CreditAccount, 'credit_limit' | 'balance'>,
  total: string,
): LimitCheck {
  const limit = amountCents(account.credit_limit);
  if (limit === 0n) {
    return { exceeded: false, available: null };
  }
  const debt = amountCents(account.balance);
  const available = limit > debt ? limit - debt : 0n;
  return { exceeded: debt + amountCents(total) > limit, available: centsText(available) };
}
