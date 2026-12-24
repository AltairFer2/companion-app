import type { LineTotals } from './saleTotals';
import { amountCents, customerDiscount, grossAmount, lineTotals, saleTotals } from './saleTotals';

const VAT = '16.0000';
const IEPS = '8.0000';

/** Los ejemplos de `modules/sales/tests/test_totals.py` de companion-api. */
describe('los ejemplos de las pruebas del servidor', () => {
  it('sin impuestos, el total es cantidad por precio', () => {
    const line = { quantity: '3', unitPrice: '10.50', discount: '0', taxRates: [] };

    expect(lineTotals(line, true)).toEqual({
      discount: '0.00',
      base: '31.50',
      tax: '0.00',
      total: '31.50',
    });
  });

  it('con el precio que ya incluye impuesto, el impuesto se extrae', () => {
    const line = { quantity: '1', unitPrice: '116.00', discount: '0', taxRates: [VAT] };

    expect(lineTotals(line, true)).toMatchObject({ base: '100.00', tax: '16.00', total: '116.00' });
  });

  it('con el precio sin impuesto, el impuesto se suma', () => {
    const line = { quantity: '1', unitPrice: '100.00', discount: '0', taxRates: [VAT] };

    expect(lineTotals(line, false)).toMatchObject({
      base: '100.00',
      tax: '16.00',
      total: '116.00',
    });
  });

  it('el descuento se resta antes de calcular el impuesto', () => {
    const line = { quantity: '2', unitPrice: '58.00', discount: '16.00', taxRates: [VAT] };

    expect(lineTotals(line, true)).toEqual({
      discount: '16.00',
      base: '86.21',
      tax: '13.79',
      total: '100.00',
    });
  });

  it.each([
    ['1', '9.99'],
    ['0.335', '187.90'],
    ['7', '3.33'],
    ['1', '0.01'],
  ])('base más impuestos da el total con %s × %s', (quantity, unitPrice) => {
    const line = { quantity, unitPrice, discount: '0', taxRates: [VAT, IEPS] };
    const cents = (amount: string) => Math.round(Number(amount) * 100);

    for (const included of [true, false]) {
      const totals = lineTotals(line, included);

      expect(totals).not.toBeNull();
      expect(cents(totals!.base) + cents(totals!.tax)).toBe(cents(totals!.total));
    }
  });

  it.each([
    ['0.125', '0.13'],
    ['0.124', '0.12'],
  ])('redondea %s a %s: la mitad sube', (unitPrice, expected) => {
    expect(grossAmount('1', unitPrice)).toBe(expected);
  });

  it('medio kilo a 0.25 son 0.13', () => {
    const line = { quantity: '0.5', unitPrice: '0.25', discount: '0', taxRates: [] };

    expect(lineTotals(line, true)?.total).toBe('0.13');
  });

  it('un descuento mayor que el importe no tiene totales', () => {
    const line = { quantity: '1', unitPrice: '10.00', discount: '10.01', taxRates: [] };

    expect(lineTotals(line, true)).toBeNull();
  });

  it('los totales de la venta son la suma de sus partidas', () => {
    const lines = [
      lineTotals({ quantity: '1', unitPrice: '116.00', discount: '0', taxRates: [VAT] }, true),
      lineTotals({ quantity: '2', unitPrice: '50.00', discount: '10.00', taxRates: [] }, true),
    ] as LineTotals[];

    expect(saleTotals(lines)).toEqual({
      subtotal: '190.00',
      subtotalBeforeDiscount: '200.00',
      discount: '10.00',
      tax: '16.00',
      total: '206.00',
    });
  });

  it('el subtotal que se muestra es el de antes del descuento', () => {
    // Dos piezas de $25.50 y una de $10.00 a un cliente con 5 % de descuento.
    const lines = [
      lineTotals(
        {
          quantity: '2',
          unitPrice: '25.50',
          discount: customerDiscount('2', '25.50', '5.00'),
          taxRates: [],
        },
        true,
      ),
      lineTotals(
        {
          quantity: '1',
          unitPrice: '10.00',
          discount: customerDiscount('1', '10.00', '5.00'),
          taxRates: [],
        },
        true,
      ),
    ] as LineTotals[];

    expect(saleTotals(lines)).toEqual({
      subtotal: '57.95',
      subtotalBeforeDiscount: '61.00',
      discount: '3.05',
      tax: '0.00',
      total: '57.95',
    });
  });
});

interface ServerCase {
  quantity: string;
  unitPrice: string;
  /** Porcentaje de descuento del cliente. */
  rate: string;
  taxRates: string[];
  include: boolean;
  gross: string;
  discount: string;
  base: string;
  tax: string;
  total: string;
}

/**
 * Resultados que entrega `modules/sales/totals.py` de companion-api al
 * ejecutarlo con estas entradas, con el descuento de cliente que calcula
 * `modules/sales/services.py`.
 */
const SERVER_CASES: ServerCase[] = [
  // prettier-ignore
  { quantity: '151.000', unitPrice: '33152.61', rate: '0.00', taxRates: ['16.0000'], include: true, gross: '5006044.11', discount: '0.00', base: '4315555.27', tax: '690488.84', total: '5006044.11' },
  // prettier-ignore
  { quantity: '606.846', unitPrice: '97812.78', rate: '13.42', taxRates: ['8.5000', '0.2500'], include: true, gross: '59357294.29', discount: '7965748.89', base: '47256593.47', tax: '4134951.93', total: '51391545.40' },
  // prettier-ignore
  { quantity: '0.001', unitPrice: '78212.91', rate: '40.54', taxRates: ['100.0000'], include: false, gross: '78.21', discount: '31.71', base: '46.50', tax: '46.50', total: '93.00' },
  // prettier-ignore
  { quantity: '106.000', unitPrice: '4198.04', rate: '12.02', taxRates: ['16.0000', '8.0000'], include: false, gross: '444992.24', discount: '53488.07', base: '391504.17', tax: '93961.00', total: '485465.17' },
  // prettier-ignore
  { quantity: '202.000', unitPrice: '6679.47', rate: '0.00', taxRates: ['100.0000'], include: true, gross: '1349252.94', discount: '0.00', base: '674626.47', tax: '674626.47', total: '1349252.94' },
  // prettier-ignore
  { quantity: '376.000', unitPrice: '69777.08', rate: '0.00', taxRates: ['100.0000'], include: false, gross: '26236182.08', discount: '0.00', base: '26236182.08', tax: '26236182.08', total: '52472364.16' },
  // prettier-ignore
  { quantity: '381.000', unitPrice: '5532.46', rate: '48.69', taxRates: ['16.0000', '8.0000'], include: true, gross: '2107867.26', discount: '1026320.57', base: '872215.07', tax: '209331.62', total: '1081546.69' },
  // prettier-ignore
  { quantity: '3473.137', unitPrice: '17156.16', rate: '0.00', taxRates: [], include: true, gross: '59585694.07', discount: '0.00', base: '59585694.07', tax: '0.00', total: '59585694.07' },
  // prettier-ignore
  { quantity: '412.000', unitPrice: '38416.99', rate: '11.75', taxRates: ['7.1234', '2.0001', '16.0000'], include: true, gross: '15827799.88', discount: '1859766.49', base: '11163397.28', tax: '2804636.11', total: '13968033.39' },
  // prettier-ignore
  { quantity: '0.001', unitPrice: '70898.81', rate: '0.00', taxRates: ['7.1234', '2.0001', '16.0000'], include: true, gross: '70.90', discount: '0.00', base: '56.66', tax: '14.24', total: '70.90' },
  // prettier-ignore
  { quantity: '120.000', unitPrice: '63327.33', rate: '42.68', taxRates: ['16.0000'], include: false, gross: '7599279.60', discount: '3243372.53', base: '4355907.07', tax: '696945.13', total: '5052852.20' },
  // prettier-ignore
  { quantity: '155.000', unitPrice: '53847.58', rate: '31.07', taxRates: ['7.1234', '2.0001', '16.0000'], include: false, gross: '8346374.90', discount: '2593218.68', base: '5753156.22', tax: '1445394.20', total: '7198550.42' },
];

const SERVER_SALE = {
  subtotal: '160604934.33',
  discount: '16741946.94',
  tax: '36986578.12',
  total: '197591512.45',
};

function computed(example: ServerCase): LineTotals | null {
  const discount = customerDiscount(example.quantity, example.unitPrice, example.rate);
  return lineTotals({ ...example, discount }, example.include);
}

describe('lo mismo que calcula el servidor', () => {
  it.each(SERVER_CASES)(
    '$quantity × $unitPrice con $rate % de descuento e impuestos $taxRates',
    (example) => {
      const { discount, base, tax, total } = example;

      expect(grossAmount(example.quantity, example.unitPrice)).toBe(example.gross);
      expect(computed(example)).toEqual({ discount, base, tax, total });
    },
  );

  it('la venta con todas esas partidas suma lo mismo', () => {
    expect(saleTotals(SERVER_CASES.map((example) => computed(example) as LineTotals))).toEqual({
      ...SERVER_SALE,
      subtotalBeforeDiscount: '177346881.27',
    });
  });

  it('subtotal antes del descuento, menos descuento, más impuestos, da el total', () => {
    const sale = saleTotals(SERVER_CASES.map((example) => computed(example) as LineTotals));

    expect(
      amountCents(sale.subtotalBeforeDiscount) - amountCents(sale.discount) + amountCents(sale.tax),
    ).toBe(amountCents(sale.total));
  });
});

describe('las entradas', () => {
  it('una venta sin partidas suma cero', () => {
    expect(saleTotals([])).toEqual({
      subtotal: '0.00',
      subtotalBeforeDiscount: '0.00',
      discount: '0.00',
      tax: '0.00',
      total: '0.00',
    });
  });

  it('un cliente sin descuento no descuenta nada', () => {
    expect(customerDiscount('3', '10.50', '0.00')).toBe('0.00');
  });

  it('un importe que no es un decimal no se calcula como si fuera cero', () => {
    expect(() => grossAmount('1', 'abc')).toThrow(RangeError);
  });
});
