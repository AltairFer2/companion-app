import { t } from '@/core/i18n';

const LOCALE = 'es-MX';
const MONEY_DECIMALS = 2;
const MAX_RATE_DECIMALS = 4;

const moneyFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: MONEY_DECIMALS,
  maximumFractionDigits: MONEY_DECIMALS,
});

const rateFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: MAX_RATE_DECIMALS });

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

/** Tasa en porcentaje, sin ceros de relleno: `16.0000` → «16 %». */
export function formatRate(value: string | number | null | undefined): string {
  const rate = toNumber(value);
  return rate === null ? t('common.emptyValue') : `${rateFormat.format(rate)} %`;
}
