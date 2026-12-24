import type { ApiClient } from '@/core/api';

import {
  countUnattended,
  keepRejection,
  markAttended,
  pendingWork,
  retryRejected,
  StillSyncingError,
  unattendedRejections,
} from './keptRejections';
import { createRow, readUnsyncedIds } from './localData';
import { KEPT_TABLE } from './schema';
import { TestDatabase } from './testDatabase';
import type { LocalTable, RejectedChange } from './types';
import { buildOperations, uploadPending } from './upload';

// La constancia de lo que la API rechazó de un recurso que guarda sus rechazos:
// aquí, una venta con sus pagos. Las filas las escribe `createRow`, como el cobro,
// y la cola se llena con lo que esa escritura cambió.

const SALES: LocalTable = {
  table: 'ope_venta',
  fields: { expected_total: { column: 'total', type: 'text' } },
  readOnly: { folio: { column: 'folio', type: 'text' } },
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

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};

const TABLES = [SALES, BRANDS];
const SALE_ID = 'venta-1';
const SALE = { expected_total: '58.00', payments: [{ amount: '50.00' }, { amount: '8.00' }] };
const MISMATCH = { total: '60.00', expected_total: '58.00' };
const INVALID_DATA = 'datos_invalidos';

function device(): TestDatabase {
  const db = new TestDatabase(TABLES);
  db.tracksWrites = true;
  return db;
}

function rejection(overrides: Partial<RejectedChange> = {}): RejectedChange {
  return {
    table: SALES.table,
    id: SALE_ID,
    code: 'total_distinto',
    message: 'El total ya no es el que se cobró.',
    sent: { action: 'create', payload: SALE, fields: [], data: MISMATCH },
    ...overrides,
  };
}

/** El reenvío de una venta que la API ya tiene: el identificador ya existe. */
function resent(overrides: Partial<NonNullable<RejectedChange['sent']>> = {}): RejectedChange {
  return rejection({
    code: INVALID_DATA,
    message: 'Revisa los datos enviados.',
    sent: { action: 'create', payload: SALE, fields: ['id'], data: {}, ...overrides },
  });
}

/** La venta baja del servidor: trae la versión y el folio que solo él pone. */
async function comeDown(db: TestDatabase): Promise<void> {
  await db.execute('UPDATE "ope_venta" SET version = 1, folio = ? WHERE id = ?', [
    'A-000001',
    SALE_ID,
  ]);
}

/** Lo que quedó sin subir desaparece del dispositivo al bajar: el servidor no lo tiene. */
async function dropLocalCopy(db: TestDatabase): Promise<void> {
  await db.execute('DELETE FROM "ope_venta_pago" WHERE id_venta_fk = ?', [SALE_ID]);
  await db.execute('DELETE FROM "ope_venta" WHERE id = ?', [SALE_ID]);
}

const states = (db: TestDatabase) =>
  db.getAll<{ estado: string; resuelto_en: string | null }>(
    `SELECT estado, resuelto_en FROM "${KEPT_TABLE}" ORDER BY rechazado_en, id`,
  );

describe('dejar constancia de un rechazo', () => {
  it('guarda la operación completa, el motivo y los datos del error, y queda por atender', async () => {
    const db = device();

    expect(await keepRejection(db.powerSync, SALES, rejection())).toBe(true);

    const [kept, ...others] = await unattendedRejections(db.powerSync, SALES);
    expect(others).toEqual([]);
    expect(kept).toEqual({
      note: expect.any(String),
      id: SALE_ID,
      payload: SALE,
      code: 'total_distinto',
      message: 'El total ya no es el que se cobró.',
      data: MISMATCH,
      rejectedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect(await countUnattended(db.powerSync, TABLES)).toBe(1);
  });

  it('un rechazo que no trae lo que se mandó también queda, con la carga vacía', async () => {
    const db = device();

    await keepRejection(db.powerSync, SALES, rejection({ sent: undefined }));

    expect(await unattendedRejections(db.powerSync, SALES)).toMatchObject([
      { id: SALE_ID, payload: {}, data: {} },
    ]);
  });

  it('el reenvío de una venta que ya bajó con su folio no deja nada: ya está registrada', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, SALE);
    await comeDown(db);

    expect(await keepRejection(db.powerSync, SALES, resent())).toBe(false);

    expect(await db.getAll(`SELECT id FROM "${KEPT_TABLE}"`)).toEqual([]);
    expect(await countUnattended(db.powerSync, TABLES)).toBe(0);
  });

  it('si ese reenvío se rechaza antes de que la venta baje, queda por atender solo hasta que baja', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, SALE);

    expect(await keepRejection(db.powerSync, SALES, resent())).toBe(true);
    expect(await countUnattended(db.powerSync, TABLES)).toBe(1);

    await comeDown(db);

    expect(await unattendedRejections(db.powerSync, SALES)).toEqual([]);
    expect(await countUnattended(db.powerSync, TABLES)).toBe(0);
    // La constancia no se borra: deja de contar porque la venta ya está registrada.
    expect(await states(db)).toEqual([{ estado: 'pendiente', resuelto_en: null }]);
  });

  it.each([
    ['otro campo inválido', resent({ fields: ['payments'] })],
    [
      'otro código',
      rejection({ sent: { action: 'create', payload: SALE, fields: ['id'], data: {} } }),
    ],
    ['una edición, no un alta', resent({ action: 'update' })],
  ])('con %s el rechazo sí queda, aunque la fila local exista sin bajar', async (_name, change) => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, SALE);

    expect(await keepRejection(db.powerSync, SALES, change)).toBe(true);
    expect(await countUnattended(db.powerSync, TABLES)).toBe(1);
  });
});

describe('lo pendiente de una base', () => {
  it('cuenta los guardados sin subir más los rechazos sin atender', async () => {
    const db = device();
    expect(await pendingWork(db.powerSync, TABLES)).toBe(0);

    await createRow(db.powerSync, SALES, SALE_ID, SALE);
    expect(await pendingWork(db.powerSync, TABLES)).toBe(1);

    await keepRejection(db.powerSync, SALES, rejection({ id: 'venta-2' }));
    expect(await pendingWork(db.powerSync, TABLES)).toBe(2);
  });

  it('solo cuenta los rechazos de los recursos que los guardan', async () => {
    const db = device();
    await keepRejection(db.powerSync, SALES, rejection());

    expect(await countUnattended(db.powerSync, [BRANDS])).toBe(0);
    expect(await pendingWork(db.powerSync, [BRANDS])).toBe(0);
  });
});

describe('dar por atendido', () => {
  it('deja de estar por atender y la constancia se conserva con su fecha', async () => {
    const db = device();
    await keepRejection(db.powerSync, SALES, rejection());
    const [kept] = await unattendedRejections(db.powerSync, SALES);

    await markAttended(db.powerSync, kept?.note ?? '');

    expect(await unattendedRejections(db.powerSync, SALES)).toEqual([]);
    const [state] = await states(db);
    expect(state).toEqual({
      estado: 'atendido',
      resuelto_en: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    // Atenderlo otra vez no cambia nada.
    await markAttended(db.powerSync, kept?.note ?? '');
    expect(await states(db)).toEqual([state]);
    expect(db.queued).toHaveLength(0);
  });
});

describe('reintentar', () => {
  /** La venta se guardó, se rechazó y su copia local ya no está. */
  async function rejectedSale(db: TestDatabase) {
    await createRow(db.powerSync, SALES, SALE_ID, SALE);
    const [first] = db.queued;
    await first?.complete();
    await keepRejection(db.powerSync, SALES, rejection());
    const [kept] = await unattendedRejections(db.powerSync, SALES);
    if (!kept) {
      throw new Error('La constancia no quedó guardada.');
    }
    return { kept, firstCrud: first?.crud ?? [] };
  }

  it('vuelve a guardar lo mismo, con el mismo identificador, y lo deja en la cola con otra llave', async () => {
    const db = device();
    const { kept, firstCrud } = await rejectedSale(db);
    const [before] = await buildOperations(firstCrud, TABLES, 'cliente-1', db.read);
    await dropLocalCopy(db);

    await retryRejected(db.powerSync, SALES, kept);

    expect(db.queued).toHaveLength(1);
    const [again] = await buildOperations(db.queued[0]?.crud ?? [], TABLES, 'cliente-1', db.read);
    expect(again).toMatchObject({ table: 'ope_venta', action: 'create', id: SALE_ID });
    expect(again?.payload).toEqual(before?.payload);
    expect(again?.key).not.toBe(before?.key);
    expect(await states(db)).toMatchObject([{ estado: 'reintentado' }]);
    expect(await unattendedRejections(db.powerSync, SALES)).toEqual([]);
  });

  it('mientras su copia local siga en el dispositivo no se puede: no guarda ni cambia la constancia', async () => {
    const db = device();
    const { kept } = await rejectedSale(db);

    await expect(retryRejected(db.powerSync, SALES, kept)).rejects.toBeInstanceOf(
      StillSyncingError,
    );

    expect(db.queued).toHaveLength(0);
    expect(await states(db)).toEqual([{ estado: 'pendiente', resuelto_en: null }]);
  });

  it('si el reintento se rechaza otra vez, queda otra constancia por atender', async () => {
    const db = device();
    const { kept } = await rejectedSale(db);
    await dropLocalCopy(db);
    await retryRejected(db.powerSync, SALES, kept);

    await keepRejection(db.powerSync, SALES, rejection());

    expect((await states(db)).map((state) => state.estado)).toEqual(['reintentado', 'pendiente']);
    expect(await countUnattended(db.powerSync, TABLES)).toBe(1);
  });
});

describe('un registro guardado con su identificador', () => {
  it('queda en una sola transacción, y sus hijas suben en el orden en que se capturaron', async () => {
    const db = device();
    const amounts = Array.from({ length: 12 }, (_item, index) => `${index + 1}.00`);

    await createRow(db.powerSync, SALES, SALE_ID, {
      expected_total: '78.00',
      payments: amounts.map((amount) => ({ amount })),
    });

    expect(db.queued).toHaveLength(1);
    const [operation, ...others] = await buildOperations(
      db.queued[0]?.crud ?? [],
      TABLES,
      'cliente-1',
      db.read,
    );
    expect(others).toEqual([]);
    expect(operation).toMatchObject({ action: 'create', id: SALE_ID });
    const payments = operation?.payload?.payments as { amount: string }[];
    // El décimo no se adelanta al segundo: la posición va con ceros a la izquierda.
    expect(payments.map((payment) => payment.amount)).toEqual(amounts);
  });

  it('guardar dos veces el mismo identificador falla y no deja nada a medias', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, SALE);

    await expect(createRow(db.powerSync, SALES, SALE_ID, SALE)).rejects.toThrow();

    expect(await db.getAll('SELECT id FROM "ope_venta"')).toHaveLength(1);
    expect(await db.getAll('SELECT id FROM "ope_venta_pago"')).toHaveLength(2);
    expect(db.queued).toHaveLength(1);
  });

  it('sigue sin subir hasta que baja del servidor con su versión', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, SALE);
    expect(await readUnsyncedIds(db.powerSync, SALES)).toEqual([SALE_ID]);

    await comeDown(db);

    expect(await readUnsyncedIds(db.powerSync, SALES)).toEqual([]);
  });
});

describe('lo que la subida entrega de un rechazo', () => {
  it('trae la operación como se mandó, los campos inválidos y los datos del error', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, SALE_ID, SALE);
    const api = {
      post: jest.fn(async (_path: string, body: { operations: { key: string; id: string }[] }) => ({
        results: body.operations.map(({ key, id }) => ({
          key,
          id,
          status: 'rejected',
          error: {
            code: INVALID_DATA,
            message: 'Revisa los datos enviados.',
            fields: { id: ['Ya existe.'], payments: ['Falta el importe.'] },
            data: MISMATCH,
          },
        })),
      })),
    } as unknown as ApiClient;
    const onRejected = jest.fn();

    await uploadPending(db.powerSync, api, TABLES, onRejected);

    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith({
      table: 'ope_venta',
      id: SALE_ID,
      code: INVALID_DATA,
      message: 'Revisa los datos enviados.',
      sent: {
        action: 'create',
        payload: {
          expected_total: '58.00',
          payments: [
            { id: `${SALE_ID}:payments:0000`, amount: '50.00' },
            { id: `${SALE_ID}:payments:0001`, amount: '8.00' },
          ],
        },
        fields: ['id', 'payments'],
        data: MISMATCH,
      },
    });
  });
});
