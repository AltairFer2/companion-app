import type { ChargedLine } from './cart';
import type { Payment } from './payments';
import { buildSaleBody } from './saleRequest';

const LINES: ChargedLine[] = [
  { variantId: 'lined', quantity: 2, unitPrice: '58.00', discount: '11.60' },
  { variantId: 'sugar-bulk', quantity: 0.75, unitPrice: '32.50', discount: '0.00' },
];

const CASH: Payment = { methodId: 'cash', typeId: 1, amount: '200.00', reference: '' };
const CHARGED_AT = new Date('2026-12-24T18:30:15.250Z');

function body(overrides: Partial<Parameters<typeof buildSaleBody>[0]> = {}) {
  return buildSaleBody({
    lines: LINES,
    customerId: null,
    payments: [CASH],
    total: '128.78',
    occurredAt: CHARGED_AT,
    ...overrides,
  });
}

describe('buildSaleBody', () => {
  it('lleva lo que se cobró: precio y descuento de cada partida, la hora del dispositivo y el total', () => {
    expect(body()).toEqual({
      customer_id: null,
      occurred_at: '2026-12-24T18:30:15.250Z',
      expected_total: '128.78',
      lines: [
        { variant_id: 'lined', quantity: '2.000', unit_price: '58.00', discount: '11.60' },
        { variant_id: 'sugar-bulk', quantity: '0.750', unit_price: '32.50', discount: '0.00' },
      ],
      payments: [{ payment_method: 'cash', amount: '200.00', reference: null }],
    });
  });

  it('el descuento va siempre, aunque sea cero: sin él la API aplicaría el que tenga hoy el cliente', () => {
    const { lines } = body({
      lines: [{ variantId: 'lined', quantity: 1, unitPrice: '58.00', discount: '0.00' }],
    });

    expect(lines).toEqual([
      { variant_id: 'lined', quantity: '1.000', unit_price: '58.00', discount: '0.00' },
    ]);
  });

  it('no lleva identificador ni folio: el primero es el del registro y el segundo lo asigna el servidor', () => {
    expect(Object.keys(body()).sort()).toEqual([
      'customer_id',
      'expected_total',
      'lines',
      'occurred_at',
      'payments',
    ]);
  });

  it('lleva al cliente de la venta', () => {
    expect(body({ customerId: 'customer-vip' }).customer_id).toBe('customer-vip');
  });

  it('la cantidad va con tres decimales, como la recibe la API', () => {
    const { lines } = body({
      lines: [{ variantId: 'sugar-bulk', quantity: 1.2346, unitPrice: '1.00', discount: '0.00' }],
    });

    expect(lines[0]?.quantity).toBe('1.235');
  });

  it('cada pago lleva su forma de pago y su importe, en el orden en que se capturaron', () => {
    const card: Payment = { methodId: 'card', typeId: 2, amount: '28.78', reference: ' AUT 4471 ' };

    expect(body({ payments: [card, { ...CASH, amount: '100.00' }] }).payments).toEqual([
      { payment_method: 'card', amount: '28.78', reference: 'AUT 4471' },
      { payment_method: 'cash', amount: '100.00', reference: null },
    ]);
  });

  it('una referencia en blanco no viaja como texto vacío', () => {
    const transfer: Payment = {
      methodId: 'transfer',
      typeId: 3,
      amount: '128.78',
      reference: '   ',
    };

    expect(body({ payments: [transfer] }).payments[0]?.reference).toBeNull();
  });
});
