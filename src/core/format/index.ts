import { t } from '@/core/i18n';

const LOCALE = 'es-MX';
const MONEY_DECIMALS = 2;
const MAX_RATE_DECIMALS = 4;

const moneyFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: MONEY_DECIMALS,
  maximumFractionDigits: MONEY_DECIMALS,
});

const rateFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: MAX_RATE_DECIMALS });

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** Una fecha sin hora, como la entrega la API: `2026-12-31`. */
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Importe como lo lee una persona: `1234.5` → «$1,234.50». La API entrega el
 * dinero como texto decimal. Hoy el catálogo de monedas solo tiene el peso.
 */
export function formatMoney(value: string | number | null | undefined): string {
  const amount = toNumber(value);
  return amount === null ? t('common.emptyValue') : `$${moneyFormat.format(amount)}`;
}

/**
 * Número sin ceros de relleno, con los decimales entre `minDecimals` y
 * `maxDecimals`: `6.0000` → «6», o «6.00» con mínimo 2; `1234.5` → «1,234.5».
 */
export function formatDecimal(
  value: string | number | null | undefined,
  maxDecimals: number,
  minDecimals = 0,
): string {
  const amount = toNumber(value);
  if (amount === null) {
    return t('common.emptyValue');
  }
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: Math.max(minDecimals, maxDecimals),
  }).format(amount);
}

/** Tasa en porcentaje, sin ceros de relleno: `16.0000` → «16 %». */
export function formatRate(value: string | number | null | undefined): string {
  const rate = toNumber(value);
  return rate === null ? t('common.emptyValue') : `${rateFormat.format(rate)} %`;
}

/**
 * Fecha como se lee en México: «31/12/2026». Acepta una fecha sola o con hora;
 * la fecha sola se arma con sus partes para que la zona horaria no la mueva de día.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) {
    return t('common.emptyValue');
  }
  const parts = DATE_ONLY.exec(value);
  const date = parts
    ? new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? t('common.emptyValue') : dateFormat.format(date);
}

/** Un momento con su hora, en la del dispositivo: «31/12/2026, 14:05». */
export function formatDateTime(value: string | null | undefined): string {
  const date = value ? new Date(value) : null;
  return !date || Number.isNaN(date.getTime())
    ? t('common.emptyValue')
    : dateTimeFormat.format(date);
}
