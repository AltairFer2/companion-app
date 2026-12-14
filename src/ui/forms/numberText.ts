export interface NumberTextOptions {
  /** Máximo de decimales. Con 0 solo se aceptan enteros. */
  decimals: number;
  allowNegative: boolean;
}

const DECIMAL_SEPARATOR = '.';
const NON_DIGITS_PATTERN = /\D/g;

/**
 * Limpia lo que escribe el usuario: deja dígitos, un solo separador decimal
 * (acepta coma o punto) y, si se permite, el signo negativo al inicio.
 */
export function sanitizeNumberText(raw: string, { decimals, allowNegative }: NumberTextOptions) {
  const trimmed = raw.trim();
  const sign = allowNegative && trimmed.startsWith('-') ? '-' : '';
  const [integerPart = '', ...decimalParts] = trimmed.replace(/,/g, DECIMAL_SEPARATOR).split('.');
  const integerDigits = integerPart.replace(NON_DIGITS_PATTERN, '');

  if (decimals === 0 || decimalParts.length === 0) {
    return sign + integerDigits;
  }

  const decimalDigits = decimalParts.join('').replace(NON_DIGITS_PATTERN, '').slice(0, decimals);
  return sign + integerDigits + DECIMAL_SEPARATOR + decimalDigits;
}

/** Número que representa el texto, o `null` si aún no forma un número («», «-», «.»). */
export function parseNumberText(text: string): number | null {
  if (!/\d/.test(text)) {
    return null;
  }
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Texto con el que se muestra un valor. Con `padDecimals` rellena con ceros: 12.5 → «12.50». */
export function formatNumberValue(value: number | null, decimals: number, padDecimals: boolean) {
  if (value === null) {
    return '';
  }
  if (padDecimals) {
    return value.toFixed(decimals);
  }
  // `toFixed` redondea al máximo de decimales y `Number` quita los ceros sobrantes.
  return String(Number(value.toFixed(decimals)));
}

/** Ajusta el valor a los límites, cuando los hay. */
export function clampNumber(value: number, min?: number, max?: number): number {
  const atLeastMin = min === undefined ? value : Math.max(min, value);
  return max === undefined ? atLeastMin : Math.min(max, atLeastMin);
}
