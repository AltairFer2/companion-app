import {
  checkCreditLimit,
  FREQUENCY_BIWEEKLY,
  FREQUENCY_MONTHLY,
  FREQUENCY_WEEKLY,
  interestFor,
  isValidRate,
  localDate,
  quoteCredit,
  scheduleFor,
} from './creditTerms';
import type { TermsDraft } from './creditTerms';
import { amountCents, centsText } from './saleTotals';

// Los casos esperados no se calcularon a mano: salen de ejecutar `interest_for` y
// `schedule_for` de `modules/finance/services.py` de companion-api con estas
// mismas entradas. `rows: null` es un plazo que la API rechaza.

const IN_PAYMENTS = 1;
const BY_DEADLINE = 2;

interface ScheduleCase extends TermsDraft {
  total: string;
  start: string;
  /** Cuántos pagos entrega la API. */
  count: number;
  /** Los pagos que entrega la API; de un calendario largo, los primeros y el último. */
  rows: [number: number, dueDate: string, amount: string][] | null;
}

// prettier-ignore
const INTEREST_CASES: [amount: string, rate: string, interest: string][] = [
  ['1000.00', '10', '100.00'],
  ['200.00', '10', '20.00'],
  ['58.00', '2.5', '1.45'],
  ['0.01', '30', '0.00'],
  ['33.33', '7.5', '2.50'],
  ['0.05', '10', '0.01'],
  ['0.15', '30', '0.05'],
  ['99999.99', '29.99', '29990.00'],
  ['12.34', '2', '0.25'],
  ['100.00', '0', '0.00'],
  ['0.25', '2', '0.01'],
  ['1234.56', '12.34', '152.34'],
  ['0.35', '10', '0.04'],
];

// prettier-ignore
const SCHEDULE_CASES: ScheduleCase[] = [
  { total: '220.00', start: '2026-01-10', termTypeId: 1, numberOfPayments: 2, frequencyId: 1, deadline: '', count: 2, rows: [[1, '2026-01-17', '110.00'], [2, '2026-01-24', '110.00']] },
  { total: '100.00', start: '2026-12-25', termTypeId: 1, numberOfPayments: 3, frequencyId: 2, deadline: '', count: 3, rows: [[1, '2027-01-09', '33.33'], [2, '2027-01-24', '33.33'], [3, '2027-02-08', '33.34']] },
  { total: '300.00', start: '2027-01-31', termTypeId: 1, numberOfPayments: 3, frequencyId: 3, deadline: '', count: 3, rows: [[1, '2027-02-28', '100.00'], [2, '2027-03-31', '100.00'], [3, '2027-04-30', '100.00']] },
  { total: '1000.01', start: '2028-01-31', termTypeId: 1, numberOfPayments: 4, frequencyId: 3, deadline: '', count: 4, rows: [[1, '2028-02-29', '250.00'], [2, '2028-03-31', '250.00'], [3, '2028-04-30', '250.00'], [4, '2028-05-31', '250.01']] },
  { total: '0.05', start: '2026-12-25', termTypeId: 1, numberOfPayments: 5, frequencyId: 1, deadline: '', count: 5, rows: [[1, '2027-01-01', '0.01'], [2, '2027-01-08', '0.01'], [3, '2027-01-15', '0.01'], [5, '2027-01-29', '0.01']] },
  { total: '0.04', start: '2026-12-25', termTypeId: 1, numberOfPayments: 5, frequencyId: 1, deadline: '', count: 0, rows: null },
  { total: '100.00', start: '2026-11-30', termTypeId: 1, numberOfPayments: 14, frequencyId: 3, deadline: '', count: 14, rows: [[1, '2026-12-30', '7.14'], [2, '2027-01-30', '7.14'], [3, '2027-02-28', '7.14'], [14, '2028-01-30', '7.18']] },
  { total: '61.00', start: '2026-12-25', termTypeId: 1, numberOfPayments: 60, frequencyId: 1, deadline: '', count: 60, rows: [[1, '2027-01-01', '1.01'], [2, '2027-01-08', '1.01'], [3, '2027-01-15', '1.01'], [60, '2028-02-18', '1.41']] },
  { total: '1100.00', start: '2026-12-25', termTypeId: 1, numberOfPayments: 1, frequencyId: 2, deadline: '', count: 1, rows: [[1, '2027-01-09', '1100.00']] },
  { total: '1100.00', start: '2026-12-25', termTypeId: 1, numberOfPayments: 61, frequencyId: 2, deadline: '', count: 0, rows: null },
  { total: '1100.00', start: '2026-12-25', termTypeId: 1, numberOfPayments: 0, frequencyId: 2, deadline: '', count: 0, rows: null },
  { total: '500.00', start: '2026-12-25', termTypeId: 2, numberOfPayments: null, frequencyId: null, deadline: '25/12/2026', count: 1, rows: [[1, '2026-12-25', '500.00']] },
  { total: '500.00', start: '2026-12-25', termTypeId: 2, numberOfPayments: null, frequencyId: null, deadline: '01/03/2027', count: 1, rows: [[1, '2027-03-01', '500.00']] },
  { total: '500.00', start: '2026-12-25', termTypeId: 2, numberOfPayments: null, frequencyId: null, deadline: '24/12/2026', count: 0, rows: null },
  { total: '10.00', start: '2026-12-29', termTypeId: 1, numberOfPayments: 3, frequencyId: 2, deadline: '', count: 3, rows: [[1, '2027-01-13', '3.33'], [2, '2027-01-28', '3.33'], [3, '2027-02-12', '3.34']] },
  { total: '10.00', start: '2026-10-31', termTypeId: 1, numberOfPayments: 2, frequencyId: 3, deadline: '', count: 2, rows: [[1, '2026-11-30', '5.00'], [2, '2026-12-31', '5.00']] },
];

function draft(overrides: Partial<TermsDraft> = {}): TermsDraft {
  return {
    termTypeId: IN_PAYMENTS,
    numberOfPayments: 4,
    frequencyId: FREQUENCY_BIWEEKLY,
    deadline: '',
    ...overrides,
  };
}

describe('el interés', () => {
  it.each(INTEREST_CASES)('de %s al %s %% es %s, como en la API', (amount, rate, interest) => {
    expect(interestFor(amount, rate)).toBe(interest);
  });

  it.each(['0', '0.00', '2', '2.00', '15.5', '30', '30.00'])('la tasa %s vale', (rate) => {
    expect(isValidRate(rate)).toBe(true);
  });

  it.each(['0.01', '1', '1.99', '30.01', '45'])('la tasa %s no vale', (rate) => {
    expect(isValidRate(rate)).toBe(false);
  });
});

describe('el calendario de pagos', () => {
  it.each(SCHEDULE_CASES.filter((item) => item.rows !== null))(
    '$total desde $start, plazo $termTypeId con $numberOfPayments pagos (frecuencia $frequencyId) o límite «$deadline»',
    ({ total, start, count, rows, ...terms }) => {
      const schedule = scheduleFor(total, start, terms);

      if (typeof schedule === 'string') {
        throw new Error(`La API acepta este plazo y aquí se rechazó: ${schedule}`);
      }
      expect(schedule).toHaveLength(count);
      for (const [number, dueDate, amount] of rows ?? []) {
        expect(schedule[number - 1]).toEqual({ number, dueDate, amount });
      }
      // Entre todos los pagos se cubre el total, ni un centavo más ni uno menos.
      const paid = schedule.reduce((sum, payment) => sum + amountCents(payment.amount), 0n);
      expect(centsText(paid)).toBe(total);
    },
  );

  it.each(SCHEDULE_CASES.filter((item) => item.rows === null))(
    'la API rechaza $total con $numberOfPayments pagos o límite «$deadline», y aquí también',
    ({ total, start, count: _count, rows: _rows, ...terms }) => {
      expect(typeof scheduleFor(total, start, terms)).toBe('string');
    },
  );

  it.each([
    ['sin número de pagos', draft({ numberOfPayments: null }), 'payments'],
    ['con cero pagos', draft({ numberOfPayments: 0 }), 'payments'],
    ['con medio pago', draft({ numberOfPayments: 2.5 }), 'payments'],
    ['con 61 pagos', draft({ numberOfPayments: 61 }), 'payments'],
    ['sin frecuencia', draft({ frequencyId: null }), 'frequency'],
    ['con una frecuencia que no existe', draft({ frequencyId: 4 }), 'frequency'],
    ['con más pagos que centavos', draft({ numberOfPayments: 60 }), 'paymentTooSmall'],
    ['sin fecha límite', draft({ termTypeId: BY_DEADLINE }), 'deadline'],
    [
      'con una fecha que no existe',
      draft({ termTypeId: BY_DEADLINE, deadline: '31/02/2027' }),
      'deadline',
    ],
    [
      'con la fecha límite de ayer',
      draft({ termTypeId: BY_DEADLINE, deadline: '24/12/2026' }),
      'deadlinePast',
    ],
  ])('%s dice qué falta', (_case, terms, problem) => {
    expect(scheduleFor('0.59', '2026-12-25', terms)).toBe(problem);
  });

  it('con fecha límite no cuentan los pagos ni la frecuencia que hayan quedado capturados', () => {
    const terms = draft({ termTypeId: BY_DEADLINE, deadline: '25/12/2026' });

    expect(scheduleFor('500.00', '2026-12-25', terms)).toEqual([
      { number: 1, dueDate: '2026-12-25', amount: '500.00' },
    ]);
  });
});

describe('el crédito de una venta', () => {
  const start = '2026-12-25';

  it('suma el interés a lo financiado y reparte el total, no lo financiado', () => {
    const quote = quoteCredit({
      financed: '200.00',
      rate: '10',
      sendsRate: false,
      draft: draft({ numberOfPayments: 2, frequencyId: FREQUENCY_WEEKLY }),
      start,
    });

    expect(quote).toEqual({
      financed: '200.00',
      rate: '10.00',
      interest: '20.00',
      total: '220.00',
      schedule: [
        { number: 1, dueDate: '2027-01-01', amount: '110.00' },
        { number: 2, dueDate: '2027-01-08', amount: '110.00' },
      ],
      terms: { term_type_id: 1, number_of_payments: 2, frequency_id: FREQUENCY_WEEKLY },
    });
  });

  it('sin tasa no hay interés', () => {
    const quote = quoteCredit({
      financed: '58.00',
      rate: '0',
      sendsRate: false,
      draft: draft(),
      start,
    });

    expect(quote).toMatchObject({ rate: '0.00', interest: '0.00', total: '58.00' });
  });

  it('la tasa viaja solo cuando la manda quien puede cambiarla', () => {
    const input = { financed: '100.00', rate: '5', draft: draft({ numberOfPayments: 1 }), start };

    const fixed = quoteCredit({ ...input, sendsRate: false });
    const chosen = quoteCredit({ ...input, sendsRate: true });

    expect(fixed).toMatchObject({ terms: { term_type_id: 1, number_of_payments: 1 } });
    expect(typeof fixed === 'string' ? {} : fixed.terms).not.toHaveProperty('rate');
    expect(chosen).toMatchObject({ terms: { rate: '5.00' } });
  });

  it('con fecha límite viaja la fecha de la API y nada de pagos', () => {
    const quote = quoteCredit({
      financed: '100.00',
      rate: '0',
      sendsRate: true,
      draft: draft({ termTypeId: BY_DEADLINE, deadline: '31/01/2027' }),
      start,
    });

    expect(quote).toMatchObject({
      schedule: [{ number: 1, dueDate: '2027-01-31', amount: '100.00' }],
      terms: { term_type_id: 2, deadline: '2027-01-31', rate: '0.00' },
    });
    expect(typeof quote === 'string' ? {} : quote.terms).not.toHaveProperty('number_of_payments');
    expect(typeof quote === 'string' ? {} : quote.terms).not.toHaveProperty('frequency_id');
  });

  it.each([
    ['una tasa fuera de rango', { rate: '1.5' }, 'rate'],
    ['un plazo incompleto', { draft: draft({ frequencyId: null }) }, 'frequency'],
  ])('con %s no hay crédito que mostrar', (_case, change, problem) => {
    const input = { financed: '100.00', rate: '10', sendsRate: true, draft: draft(), start };

    expect(quoteCredit({ ...input, ...change })).toBe(problem);
  });

  it('mensual desde el último día del mes cae en el último día de cada mes', () => {
    const quote = quoteCredit({
      financed: '300.00',
      rate: '0',
      sendsRate: false,
      draft: draft({ numberOfPayments: 3, frequencyId: FREQUENCY_MONTHLY }),
      start: '2027-01-31',
    });

    expect(typeof quote === 'string' ? [] : quote.schedule.map((row) => row.dueDate)).toEqual([
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });
});

describe('el límite de crédito', () => {
  it('cuenta lo que ya debe más el crédito nuevo con su interés', () => {
    const account = { credit_limit: '1500.00', balance: '400.00' };

    expect(checkCreditLimit(account, '1100.00')).toEqual({ exceeded: false, available: '1100.00' });
    expect(checkCreditLimit(account, '1100.01')).toEqual({ exceeded: true, available: '1100.00' });
  });

  it('un límite de cero es no tener límite', () => {
    expect(checkCreditLimit({ credit_limit: '0.00', balance: '99999.00' }, '50000.00')).toEqual({
      exceeded: false,
      available: null,
    });
  });

  it('a quien ya debe más que su límite no le queda nada', () => {
    expect(checkCreditLimit({ credit_limit: '100.00', balance: '150.00' }, '0.01')).toEqual({
      exceeded: true,
      available: '0.00',
    });
  });
});

describe('el día de la venta', () => {
  it('es el del dispositivo, no el de UTC', () => {
    // Las 23:30 de aquí: el día que cuenta es el que ve la persona.
    expect(localDate(new Date(2026, 11, 25, 23, 30))).toBe('2026-12-25');
    expect(localDate(new Date(2027, 0, 5, 0, 10))).toBe('2027-01-05');
  });
});
