import { clampNumber, formatNumberValue, parseNumberText, sanitizeNumberText } from './numberText';

const INTEGER = { decimals: 0, allowNegative: false };
const MONEY = { decimals: 2, allowNegative: false };

describe('sanitizeNumberText', () => {
  it.each([
    ['123', '123'],
    ['12a3', '123'],
    ['12.9', '12'],
    ['-5', '5'],
    ['', ''],
  ])('como entero convierte «%s» en «%s»', (raw, expected) => {
    expect(sanitizeNumberText(raw, INTEGER)).toBe(expected);
  });

  it.each([
    ['12.5', '12.5'],
    ['12,5', '12.5'],
    ['12.', '12.'],
    ['.5', '.5'],
    ['12.345', '12.34'],
    ['1.2.3', '1.23'],
    ['$ 1,5 0', '1.50'],
  ])('con dos decimales convierte «%s» en «%s»', (raw, expected) => {
    expect(sanitizeNumberText(raw, MONEY)).toBe(expected);
  });

  it('conserva el signo negativo solo si se permite', () => {
    expect(sanitizeNumberText('-12.5', { decimals: 2, allowNegative: true })).toBe('-12.5');
    expect(sanitizeNumberText('-12.5', MONEY)).toBe('12.5');
  });
});

describe('parseNumberText', () => {
  it.each([
    ['12', 12],
    ['12.', 12],
    ['.5', 0.5],
    ['-3.25', -3.25],
    ['0', 0],
  ])('interpreta «%s» como %d', (text, expected) => {
    expect(parseNumberText(text)).toBe(expected);
  });

  it.each(['', '-', '.', '-.'])('devuelve null para «%s», que aún no es un número', (text) => {
    expect(parseNumberText(text)).toBeNull();
  });
});

describe('formatNumberValue', () => {
  it('muestra vacío cuando no hay valor', () => {
    expect(formatNumberValue(null, 2, true)).toBe('');
  });

  it('rellena los decimales solo si se pide', () => {
    expect(formatNumberValue(12.5, 2, true)).toBe('12.50');
    expect(formatNumberValue(12.5, 2, false)).toBe('12.5');
    expect(formatNumberValue(7, 0, false)).toBe('7');
  });

  it('redondea al máximo de decimales, sin arrastrar el error de coma flotante', () => {
    expect(formatNumberValue(0.1 + 0.2, 2, false)).toBe('0.3');
    expect(formatNumberValue(1.005, 3, true)).toBe('1.005');
  });
});

describe('clampNumber', () => {
  it('ajusta el valor a los límites que existan', () => {
    expect(clampNumber(-1, 0, 10)).toBe(0);
    expect(clampNumber(11, 0, 10)).toBe(10);
    expect(clampNumber(5, 0, 10)).toBe(5);
    expect(clampNumber(-5, undefined, 10)).toBe(-5);
    expect(clampNumber(50, 0)).toBe(50);
  });
});
