import type { CartLine } from './cart';
import type { Payment } from './payments';
import { buildSaleRequest } from './saleRequest';

const SALE_ID = '0b0f4a52-5a0e-4d0c-9a51-3a1f6b2c7d10';

const LINES: CartLine[] = [
  { variantId: 'lined', productId: 'notebook', description: 'Cuaderno Raya', quantity: 2 },
  { variantId: 'sugar-bulk', productId: 'sugar', description: 'Azúcar', quantity: 0.75 },
];

const CASH: Payment = { methodId: 'cash', typeId: 1, amount: '200.00', reference: '' };

describe('buildSaleRequest', () => {
  it('envía qué se vende y con qué se paga, con el identificador del dispositivo', () => {
    const request = buildSaleRequest({
      id: SALE_ID,
      lines: LINES,
      customerId: null,
      payments: [CASH],
    });

    expect(request).toEqual({
      id: SALE_ID,
      lines: [
        { variant_id: 'lined', quantity: '2.000' },
        { variant_id: 'sugar-bulk', quantity: '0.750' },
      ],
      payments: [{ payment_method: 'cash', amount: '200.00' }],
    });
  });

  it('no envía precios, descuentos ni totales: los pone la API', () => {
    const request = buildSaleRequest({
      id: SALE_ID,
      lines: LINES,
      customerId: null,
      payments: [CASH],
    });

    expect(Object.keys(request).sort()).toEqual(['id', 'lines', 'payments']);
    for (const line of request.lines) {
      expect(Object.keys(line).sort()).toEqual(['quantity', 'variant_id']);
    }
  });

  it('lleva el cliente solo si la venta tiene uno', () => {
    const request = buildSaleRequest({
      id: SALE_ID,
      lines: LINES,
      customerId: 'customer-vip',
      payments: [CASH],
    });

    expect(request.customer_id).toBe('customer-vip');
  });

  it('la referencia viaja sin espacios sobrantes y solo si se escribió', () => {
    const card: Payment = { methodId: 'card', typeId: 2, amount: '50.00', reference: ' AUT 123 ' };
    const blank: Payment = { methodId: 'transfer', typeId: 3, amount: '8.00', reference: '   ' };

    const request = buildSaleRequest({
      id: SALE_ID,
      lines: LINES,
      customerId: null,
      payments: [card, blank],
    });

    expect(request.payments).toEqual([
      { payment_method: 'card', amount: '50.00', reference: 'AUT 123' },
      { payment_method: 'transfer', amount: '8.00' },
    ]);
  });

  it('la misma venta produce siempre la misma carga', () => {
    const draft = { id: SALE_ID, lines: LINES, customerId: null, payments: [CASH] };

    expect(JSON.stringify(buildSaleRequest(draft))).toBe(JSON.stringify(buildSaleRequest(draft)));
  });
});
