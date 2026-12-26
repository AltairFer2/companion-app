import { keepRejection, retryRejected, unattendedRejections } from './keptRejections';
import { createRow, readRow, saveRow } from './localData';
import { toWriteOnlyColumns, toWriteOnlyPayload } from './rows';
import { buildSchema } from './schema';
import { TestDatabase } from './testDatabase';
import type { LocalTable, RejectedChange } from './types';
import type { SyncOperation } from './upload';
import { buildOperations } from './upload';

// Un objeto que la API recibe dentro del registro y no devuelve con él
// (`LocalTable.writeOnly`): aquí, el plazo del crédito de una venta. Las filas las
// escriben `createRow` y `saveRow`, como las pantallas, y la cola se llena con lo
// que esas escrituras cambiaron.

const TERMS = {
  term_type_id: { column: 'local_credito_tipo_plazo', type: 'integer' },
  number_of_payments: {
    column: 'local_credito_numero_pagos',
    type: 'integer',
    omitWhenNull: true,
  },
  deadline: { column: 'local_credito_fecha_limite', type: 'text', omitWhenNull: true },
  rate: { column: 'local_credito_tasa', type: 'text', omitWhenNull: true },
} as const;

const SALES: LocalTable = {
  table: 'ope_venta',
  fields: { expected_total: { column: 'total', type: 'text' } },
  readOnly: { folio: { column: 'folio', type: 'text' } },
  writeOnly: { credit_terms: { fields: TERMS } },
  children: {
    payments: {
      kind: 'rows',
      table: 'ope_venta_pago',
      parentColumn: 'id_venta_fk',
      fields: { amount: { column: 'importe', type: 'text' } },
    },
  },
  keepsRejections: true,
};

const TABLES = [SALES];
const SALE_ID = 'venta-1';
const IN_PAYMENTS = { term_type_id: 1, number_of_payments: 4, rate: '10.00' };
const ON_CREDIT = {
  expected_total: '58.00',
  payments: [{ amount: '58.00' }],
  credit_terms: IN_PAYMENTS,
};
const IN_CASH = { expected_total: '58.00', payments: [{ amount: '58.00' }] };

function device(): TestDatabase {
  const db = new TestDatabase(TABLES);
  db.tracksWrites = true;
  return db;
}

async function queuedOperations(db: TestDatabase): Promise<SyncOperation[]> {
  const operations: SyncOperation[] = [];
  for (const { crud } of db.queued) {
    operations.push(...(await buildOperations(crud, TABLES, 'cliente-1', db.read)));
  }
  return operations;
}

/** La API ya respondió por lo que esperaba en la cola. */
async function emptyQueue(db: TestDatabase): Promise<void> {
  while (db.queued[0]) {
    await db.queued[0].complete();
  }
}

const storedTerms = (db: TestDatabase) =>
  db.getAll(
    'SELECT local_credito_tipo_plazo, local_credito_numero_pagos, local_credito_fecha_limite, local_credito_tasa FROM "ope_venta"',
  );

describe('las columnas de un objeto de solo escritura', () => {
  it('cada campo capturado va a su columna, con el tipo de la columna', () => {
    expect(toWriteOnlyColumns(SALES.writeOnly, ON_CREDIT)).toEqual({
      local_credito_tipo_plazo: 1,
      local_credito_numero_pagos: 4,
      local_credito_tasa: '10.00',
    });
  });

  it.each([
    ['no viene', {}],
    ['viene vacío', { credit_terms: null }],
    ['no es un objeto', { credit_terms: 'en pagos' }],
    ['es una lista', { credit_terms: [IN_PAYMENTS] }],
  ])('si el objeto %s, no se toca ninguna columna', (_case, body) => {
    expect(toWriteOnlyColumns(SALES.writeOnly, body)).toEqual({});
  });

  it('una tabla sin objetos de solo escritura no agrega columnas ni carga', () => {
    expect(toWriteOnlyColumns(undefined, ON_CREDIT)).toEqual({});
    expect(toWriteOnlyPayload(undefined, { local_credito_tipo_plazo: 1 })).toEqual({});
  });

  it('el esquema local las crea en la misma tabla del registro', () => {
    const sales = buildSchema(TABLES).tables.find((table) => table.name === 'ope_venta');

    expect(sales?.columns.map((column) => [column.name, column.type])).toEqual(
      expect.arrayContaining([
        ['local_credito_tipo_plazo', 'INTEGER'],
        ['local_credito_numero_pagos', 'INTEGER'],
        ['local_credito_fecha_limite', 'TEXT'],
        ['local_credito_tasa', 'TEXT'],
      ]),
    );
  });
});

describe('la carga que sube', () => {
  it('lleva el objeto anidado, sin los campos opcionales que nadie capturó', () => {
    const columns = { local_credito_tipo_plazo: 2, local_credito_fecha_limite: '2026-12-31' };

    expect(toWriteOnlyPayload(SALES.writeOnly, columns)).toEqual({
      credit_terms: { term_type_id: 2, deadline: '2026-12-31' },
    });
  });

  it.each([
    ['sin sus columnas', {}],
    ['con todas vacías', { local_credito_tipo_plazo: null, local_credito_tasa: null }],
  ])('un cambio %s no lleva el objeto', (_case, columns) => {
    expect(toWriteOnlyPayload(SALES.writeOnly, columns)).toEqual({});
  });
});

describe('un registro guardado con su objeto de solo escritura', () => {
  it('lo conserva en el dispositivo y sube anidado con el alta', async () => {
    const db = device();

    await createRow(db.powerSync, SALES, SALE_ID, ON_CREDIT);

    expect(await storedTerms(db)).toEqual([
      {
        local_credito_tipo_plazo: 1,
        local_credito_numero_pagos: 4,
        local_credito_fecha_limite: null,
        local_credito_tasa: '10.00',
      },
    ]);
    const [sale, ...others] = await queuedOperations(db);
    expect(others).toEqual([]);
    expect(sale).toMatchObject({ action: 'create', id: SALE_ID });
    expect(sale?.payload).toEqual({
      expected_total: '58.00',
      payments: [{ id: expect.any(String), amount: '58.00' }],
      credit_terms: IN_PAYMENTS,
    });
  });

  it('sin el objeto, el alta sube como siempre: sin ese campo', async () => {
    const db = device();

    await createRow(db.powerSync, SALES, SALE_ID, IN_CASH);

    const [sale] = await queuedOperations(db);
    expect(sale?.payload).toEqual({
      expected_total: '58.00',
      payments: [{ id: expect.any(String), amount: '58.00' }],
    });
  });

  it('nunca se lee: el registro sale del dispositivo sin él', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, ON_CREDIT);

    const sale = await readRow<Record<string, unknown>>(db.powerSync, SALES, SALE_ID);

    expect(sale).toMatchObject({ id: SALE_ID, expected_total: '58.00' });
    expect(sale).not.toHaveProperty('credit_terms');
    expect(Object.keys(sale ?? {}).filter((field) => field in TERMS)).toEqual([]);
  });

  it('el alta desde un formulario también lo guarda y lo sube', async () => {
    const db = device();

    const id = await saveRow(db.powerSync, SALES, {
      body: { expected_total: '10.00', credit_terms: { term_type_id: 2, deadline: '2026-12-31' } },
    });

    const [sale] = await queuedOperations(db);
    expect(sale).toMatchObject({ action: 'create', id });
    expect(sale?.payload).toMatchObject({
      expected_total: '10.00',
      credit_terms: { term_type_id: 2, deadline: '2026-12-31' },
    });
  });

  it('un cambio posterior que no lo captura no lo vuelve a mandar', async () => {
    const db = device();
    const id = await saveRow(db.powerSync, SALES, { body: ON_CREDIT });
    await emptyQueue(db);

    await saveRow(db.powerSync, SALES, { id, body: { expected_total: '60.00' } });

    const [change] = await queuedOperations(db);
    expect(change).toMatchObject({ action: 'update', id });
    expect(change?.payload).not.toHaveProperty('credit_terms');
  });
});

describe('el reintento de un registro rechazado', () => {
  function rejected(payload: Record<string, unknown>): RejectedChange {
    return {
      table: SALES.table,
      id: SALE_ID,
      code: 'limite_de_credito_excedido',
      message: 'El crédito rebasa el límite del cliente.',
      sent: { action: 'create', payload, fields: [], data: {} },
    };
  }

  it('vuelve a subir el objeto anidado, idéntico al que se rechazó', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, ON_CREDIT);
    const [first] = await queuedOperations(db);
    // La API la rechaza: sale de la cola y, al bajar, su copia local desaparece.
    await keepRejection(db.powerSync, SALES, rejected(first?.payload ?? {}));
    await emptyQueue(db);
    await db.execute('DELETE FROM "ope_venta_pago" WHERE id_venta_fk = ?', [SALE_ID]);
    await db.execute('DELETE FROM "ope_venta" WHERE id = ?', [SALE_ID]);
    const [kept] = await unattendedRejections(db.powerSync, SALES);

    await retryRejected(db.powerSync, SALES, kept!);

    const [second, ...others] = await queuedOperations(db);
    expect(others).toEqual([]);
    expect(second?.id).toBe(SALE_ID);
    expect(second?.payload?.credit_terms).toEqual(IN_PAYMENTS);
    expect(second?.payload).toEqual({
      expected_total: '58.00',
      payments: [{ id: expect.any(String), amount: '58.00' }],
      credit_terms: IN_PAYMENTS,
    });
    expect(await storedTerms(db)).toEqual([
      {
        local_credito_tipo_plazo: 1,
        local_credito_numero_pagos: 4,
        local_credito_fecha_limite: null,
        local_credito_tasa: '10.00',
      },
    ]);
  });
});
