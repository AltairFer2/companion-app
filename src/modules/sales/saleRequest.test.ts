import { toWriteOnlyPayload } from '@/core/sync/rows';

import type { ChargedLine } from './cart';
import type { Payment } from './payments';
import { LOCAL_SALES } from './saleData';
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

  it('sin pago a crédito no lleva plazo', () => {
    expect(body()).not.toHaveProperty('credit_terms');
    expect(body({ creditTerms: undefined })).not.toHaveProperty('credit_terms');
  });

  it('la venta a crédito lleva su plazo tal como se acordó', () => {
    const creditTerms = { term_type_id: 1, number_of_payments: 4, frequency_id: 2, rate: '10.00' };

    const sale = body({ customerId: 'customer-vip', creditTerms });

    expect(sale.credit_terms).toEqual(creditTerms);
    expect(Object.keys(sale).sort()).toEqual([
      'credit_terms',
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

describe('el plazo del crédito que sube con la venta', () => {
  it('lleva solo lo que se acordó: lo que quedó vacío no viaja como nulo', () => {
    const byDeadline = {
      local_credito_tipo_plazo: 2,
      local_credito_numero_pagos: null,
      local_credito_frecuencia: null,
      local_credito_fecha_limite: '2027-01-24',
      local_credito_tasa: null,
    };
    const inPayments = {
      local_credito_tipo_plazo: 1,
      local_credito_numero_pagos: 4,
      local_credito_frecuencia: 1,
      local_credito_fecha_limite: null,
      local_credito_tasa: '5.00',
    };

    expect(toWriteOnlyPayload(LOCAL_SALES.writeOnly, byDeadline)).toEqual({
      credit_terms: { term_type_id: 2, deadline: '2027-01-24' },
    });
    expect(toWriteOnlyPayload(LOCAL_SALES.writeOnly, inPayments)).toEqual({
      credit_terms: { term_type_id: 1, number_of_payments: 4, frequency_id: 1, rate: '5.00' },
    });
  });

  it('una venta sin pago a crédito no lleva plazo', () => {
    expect(toWriteOnlyPayload(LOCAL_SALES.writeOnly, { local_credito_tipo_plazo: null })).toEqual(
      {},
    );
  });
});
