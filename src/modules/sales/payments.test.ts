import { PAYMENT_TYPE_CASH, PAYMENT_TYPE_CREDIT } from '@/core/catalogs';

import type { Payment, PaymentMethod } from './payments';
import { cashSuggestions, chargeable, checkPayments, MAX_PAYMENTS, remainderFor } from './payments';

const CARD_TYPE = 2;
const TRANSFER_TYPE = 3;

const cash = (amount: string): Payment => ({
  methodId: 'cash',
  typeId: PAYMENT_TYPE_CASH,
  amount,
  reference: '',
});
const card = (amount: string): Payment => ({
  methodId: 'card',
  typeId: CARD_TYPE,
  amount,
  reference: '',
});
const credit = (amount: string): Payment => ({
  methodId: 'credit',
  typeId: PAYMENT_TYPE_CREDIT,
  amount,
  reference: '',
});

describe('chargeable', () => {
  const method = (name: string, typeId: number): PaymentMethod => ({ id: name, name, typeId });

  it('sin pedirlo deja fuera el crédito: es para quien puede consultar la cuenta del cliente', () => {
    const methods = [method('Fiado', PAYMENT_TYPE_CREDIT), method('Tarjeta', CARD_TYPE)];

    expect(chargeable(methods).map(({ name }) => name)).toEqual(['Tarjeta']);
    expect(chargeable(methods, { credit: false }).map(({ name }) => name)).toEqual(['Tarjeta']);
  });

  it('con crédito ofrece todas las formas de ese tipo, al final y por nombre', () => {
    const methods = [
      method('Fiado', PAYMENT_TYPE_CREDIT),
      method('Tarjeta', CARD_TYPE),
      method('Crédito', PAYMENT_TYPE_CREDIT),
      method('Efectivo', PAYMENT_TYPE_CASH),
      method('Apartado', CARD_TYPE),
    ];

    expect(chargeable(methods, { credit: true }).map(({ name }) => name)).toEqual([
      'Efectivo',
      'Apartado',
      'Tarjeta',
      'Crédito',
      'Fiado',
    ]);
  });

  it('pone primero el efectivo y lo demás por nombre', () => {
    const methods = [
      method('Transferencia', TRANSFER_TYPE),
      method('Tarjeta', CARD_TYPE),
      method('Efectivo', PAYMENT_TYPE_CASH),
    ];

    expect(chargeable(methods).map(({ name }) => name)).toEqual([
      'Efectivo',
      'Tarjeta',
      'Transferencia',
    ]);
  });

  it('no cambia la lista que recibe', () => {
    const methods = [method('Tarjeta', CARD_TYPE), method('Efectivo', PAYMENT_TYPE_CASH)];

    chargeable(methods);

    expect(methods.map(({ name }) => name)).toEqual(['Tarjeta', 'Efectivo']);
  });
});

/** Las reglas de `register_sale` en `modules/sales/services.py` de companion-api. */
describe('checkPayments', () => {
  it('el pago exacto cubre el total y no deja cambio', () => {
    expect(checkPayments('116.00', [card('116.00')])).toEqual({
      paid: '116.00',
      missing: '0.00',
      change: '0.00',
      problem: null,
    });
  });

  it('el efectivo de más se devuelve como cambio', () => {
    expect(checkPayments('116.00', [cash('200.00')])).toEqual({
      paid: '200.00',
      missing: '0.00',
      change: '84.00',
      problem: null,
    });
  });

  it('con un centavo menos el pago no alcanza', () => {
    expect(checkPayments('116.00', [cash('115.99')])).toEqual({
      paid: '115.99',
      missing: '0.01',
      change: '0.00',
      problem: 'insufficient',
    });
  });

  it('lo que no es efectivo no puede pasarse del total', () => {
    expect(checkPayments('116.00', [card('116.01')])).toMatchObject({
      change: '0.01',
      problem: 'changeNotFromCash',
    });
  });

  it('en un pago dividido el cambio sale solo del efectivo', () => {
    // Sobran 34.00 y entraron 50.00 en efectivo: se pueden devolver.
    expect(checkPayments('116.00', [card('100.00'), cash('50.00')])).toMatchObject({
      paid: '150.00',
      change: '34.00',
      problem: null,
    });
    // Sobran 34.00 y solo entraron 20.00 en efectivo: la API lo rechaza.
    expect(checkPayments('116.00', [card('130.00'), cash('20.00')])).toMatchObject({
      change: '34.00',
      problem: 'changeNotFromCash',
    });
  });

  it('el cambio puede ser todo el efectivo, pero no más', () => {
    expect(checkPayments('100.00', [card('100.00'), cash('20.00')]).problem).toBeNull();
    expect(checkPayments('100.00', [card('100.01'), cash('20.00')]).problem).toBe(
      'changeNotFromCash',
    );
  });

  it('ningún pago puede ser menor de un centavo', () => {
    expect(checkPayments('10.00', [cash('10.00'), card('0.00')]).problem).toBe('belowMinimum');
    expect(checkPayments('10.00', [cash('9.99'), card('0.01')]).problem).toBeNull();
  });

  it('sin pagos no hay nada que enviar', () => {
    expect(checkPayments('10.00', [])).toEqual({
      paid: '0.00',
      missing: '10.00',
      change: '0.00',
      problem: 'none',
    });
  });

  it('admite hasta diez pagos', () => {
    const payments = (count: number) => Array.from({ length: count }, () => cash('1.00'));

    expect(checkPayments('10.00', payments(MAX_PAYMENTS)).problem).toBeNull();
    expect(checkPayments('10.00', payments(MAX_PAYMENTS + 1)).problem).toBe('tooMany');
  });

  it('suma en centavos enteros, sin errores de punto flotante', () => {
    // 0.1 + 0.2 no da 0.3 con números de punto flotante.
    expect(checkPayments('0.30', [cash('0.10'), card('0.20')])).toEqual({
      paid: '0.30',
      missing: '0.00',
      change: '0.00',
      problem: null,
    });
    expect(checkPayments('90071992547409.93', [card('90071992547409.93')]).problem).toBeNull();
  });
});

describe('el pago a crédito', () => {
  it('es lo que falta después de los demás pagos', () => {
    expect(remainderFor('300.00', [])).toBe('300.00');
    expect(remainderFor('300.00', [cash('100.00')])).toBe('200.00');
    expect(remainderFor('300.00', [cash('100.00'), card('199.99')])).toBe('0.01');
  });

  it('si los demás ya cubren el total, no queda nada que financiar', () => {
    expect(remainderFor('300.00', [cash('300.00')])).toBe('0.00');
    expect(remainderFor('300.00', [cash('500.00')])).toBe('0.00');
  });

  it('cubre el total solo o junto con otros pagos', () => {
    expect(checkPayments('300.00', [credit('300.00')]).problem).toBeNull();
    expect(checkPayments('300.00', [cash('100.00'), credit('200.00')])).toEqual({
      paid: '300.00',
      missing: '0.00',
      change: '0.00',
      problem: null,
    });
  });

  it('una venta lleva un solo pago a crédito', () => {
    const check = checkPayments('300.00', [credit('200.00'), credit('100.00')]);

    expect(check.problem).toBe('creditRepeated');
    // Va antes que el mínimo: el segundo pago a crédito no tiene importe propio.
    expect(checkPayments('300.00', [credit('300.00'), credit('0.00')]).problem).toBe(
      'creditRepeated',
    );
  });

  it('con crédito nunca hay cambio, aunque sobre efectivo de donde darlo', () => {
    // La API lo aceptaría: financiar 150 y devolver 50 en efectivo.
    expect(checkPayments('300.00', [cash('200.00'), credit('150.00')])).toEqual({
      paid: '350.00',
      missing: '0.00',
      change: '50.00',
      problem: 'creditWithChange',
    });
    expect(checkPayments('300.00', [credit('300.01')]).problem).toBe('creditWithChange');
  });

  it('si no alcanza, lo primero que se dice es que falta', () => {
    expect(checkPayments('300.00', [cash('50.00'), credit('200.00')]).problem).toBe('insufficient');
  });

  it('sin nada que financiar, el pago a crédito no llega al mínimo', () => {
    expect(checkPayments('300.00', [cash('300.00'), credit('0.00')]).problem).toBe('belowMinimum');
  });
});

describe('cashSuggestions', () => {
  it('propone el siguiente múltiplo de cada billete, de menor a mayor', () => {
    expect(cashSuggestions('116.00')).toEqual(['120.00', '150.00', '200.00', '500.00']);
  });

  it('no repite un importe al que llegan dos billetes', () => {
    expect(cashSuggestions('87.50')).toEqual(['100.00', '200.00', '500.00', '1000.00']);
  });

  it('nunca propone el total mismo: para eso está «Exacto»', () => {
    expect(cashSuggestions('100.00')).toEqual(['200.00', '500.00', '1000.00']);
    expect(cashSuggestions('1000.00')).toEqual([]);
  });

  it('con un total pequeño propone los billetes más chicos', () => {
    expect(cashSuggestions('9.99')).toEqual(['20.00', '50.00', '100.00', '200.00']);
  });

  it('con un total mayor que cualquier billete sigue proponiendo', () => {
    expect(cashSuggestions('1234.50')).toEqual(['1240.00', '1250.00', '1300.00', '1400.00']);
  });
});
