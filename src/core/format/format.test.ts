import { formatDate, formatDecimal, formatMoney, formatRate } from './index';

describe('formatos', () => {
  it('muestra el dinero con separadores y dos decimales', () => {
    expect(formatMoney('1234.5')).toBe('$1,234.50');
    expect(formatMoney(null)).toBe('—');
  });

  it('muestra la tasa sin ceros de relleno', () => {
    expect(formatRate('16.0000')).toBe('16 %');
  });

  it('muestra la fecha como día, mes y año', () => {
    expect(formatDate('2026-12-31')).toBe('31/12/2026');
    expect(formatDate('2027-01-05')).toBe('05/01/2027');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('no-es-fecha')).toBe('—');
  });
});

describe('formatDecimal', () => {
  it('quita los ceros de relleno y respeta el mínimo de decimales', () => {
    expect(formatDecimal('6.0000', 4)).toBe('6');
    expect(formatDecimal('6.0000', 4, 2)).toBe('6.00');
    expect(formatDecimal('6.1250', 4, 2)).toBe('6.125');
    expect(formatDecimal(33.3333, 2)).toBe('33.33');
    expect(formatDecimal('1234.5', 2)).toBe('1,234.5');
    expect(formatDecimal(null, 2)).toBe('—');
  });
});
