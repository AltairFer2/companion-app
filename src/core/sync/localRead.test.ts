import { keepRejection, markAttended, unattendedRejections } from './keptRejections';
import {
  createRow,
  readPage,
  readRow,
  readVersion,
  saveRow,
  waitForNewerVersion,
} from './localData';
import { buildSchema } from './schema';
import { TestDatabase } from './testDatabase';
import type { LocalTable, RejectedChange } from './types';
import { SYNC_FILTER, SYNC_PENDING, SYNC_REJECTED } from './types';
import { buildOperations } from './upload';

// Lo que una lista leída del dispositivo necesita para mostrar lo que pone el
// servidor: orden declarado, columnas de solo lectura, filtros sobre ellas y
// saber qué nació aquí y todavía no baja. Aquí, una venta con sus pagos.

const SALES: LocalTable = {
  table: 'ope_venta',
  fields: {
    occurred_at: { column: 'ocurrida_en', type: 'text' },
    expected_total: { column: 'total', type: 'text' },
  },
  readOnly: {
    folio: { column: 'folio', type: 'text' },
    state_id: { column: 'id_estado_venta_fk', type: 'integer' },
  },
  search: ['folio', 'payments.reference'],
  order: { field: 'occurred_at', descending: true, instant: true },
  children: {
    payments: {
      kind: 'rows',
      table: 'ope_venta_pago',
      parentColumn: 'id_venta_fk',
      fields: {
        method: { column: 'id_metodo_pago_fk', type: 'text' },
        amount: { column: 'importe', type: 'text' },
      },
      readOnly: { reference: { column: 'referencia', type: 'text' } },
      lookups: {
        method_name: { table: 'ope_metodo_pago', key: 'id_metodo_pago_fk', column: 'nombre' },
      },
    },
  },
  keepsRejections: true,
};

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};

const TABLES = [SALES, BRANDS];
const COMPLETED = 1;
const CANCELLED = 2;
const PAGE = { page: 1, pageSize: 25 };
const CLIENT_ID = 'cliente-1';

interface SaleRow {
  id: string;
  version: number | null;
  folio: string | null;
  state_id: number | null;
  expected_total: string;
  is_rejected?: boolean;
  payments: { amount: string; reference: string | null; method_name: string | null }[];
}

function device(): TestDatabase {
  const db = new TestDatabase(TABLES);
  db.tracksWrites = true;
  return db;
}

/** Una venta que ya bajó del servidor, con su folio, su estado y su versión. */
function seedSale(
  db: TestDatabase,
  id: string,
  occurredAt: string,
  extra: Record<string, string | number | null> = {},
): void {
  db.seed('ope_venta', {
    id,
    folio: id.toUpperCase(),
    ocurrida_en: occurredAt,
    total: '58.00',
    id_estado_venta_fk: COMPLETED,
    id_estatus_fk: 1,
    version: 1,
    ...extra,
  });
}

function rejection(id: string): RejectedChange {
  return {
    table: SALES.table,
    id,
    code: 'total_distinto',
    message: 'El total ya no es el que se cobró.',
    sent: { action: 'create', payload: { expected_total: '58.00' }, fields: [], data: {} },
  };
}

async function folios(db: TestDatabase, query: object = {}): Promise<(string | null)[]> {
  const page = await readPage<SaleRow>(db.powerSync, SALES, { ...PAGE, ...query });
  return page.results.map((sale) => sale.folio);
}

describe('orden de la lectura local', () => {
  it('sin orden declarado sale por id', async () => {
    const db = new TestDatabase(TABLES);
    db.seed('ope_marca', { id: 'b', nombre: 'Segunda', id_estatus_fk: 1, version: 1 });
    db.seed('ope_marca', { id: 'a', nombre: 'Primera', id_estatus_fk: 1, version: 1 });

    const page = await readPage<{ id: string }>(db.powerSync, BRANDS, PAGE);

    expect(page.results.map((brand) => brand.id)).toEqual(['a', 'b']);
  });

  it('con orden descendente la más reciente va primero, aunque su id sea menor', async () => {
    const db = device();
    seedSale(db, 'w-3', '2026-12-22 10:00:00.000000Z');
    seedSale(db, 'w-1', '2026-12-24 09:30:00.000000Z');
    seedSale(db, 'w-2', '2026-12-23 18:00:00.000000Z');

    expect(await folios(db)).toEqual(['W-1', 'W-2', 'W-3']);
  });

  it('compara el momento y no su texto: lo del servidor y lo del dispositivo se escriben distinto', async () => {
    const db = device();
    // Lo que baja puede separar fecha y hora con un espacio; el dispositivo usa una «T».
    // Como texto, la «T» iría después de cualquier hora escrita con espacio.
    seedSale(db, 'tarde', '2026-12-24 18:00:00.000000Z');
    seedSale(db, 'noche', '2026-12-24 23:59:59.000000Z');
    await createRow(db.powerSync, SALES, 'pendiente', {
      occurred_at: '2026-12-24T19:00:00.000Z',
      expected_total: '10.00',
    });

    const page = await readPage<SaleRow>(db.powerSync, SALES, PAGE);

    expect(page.results.map((sale) => sale.id)).toEqual(['noche', 'pendiente', 'tarde']);
  });

  it('compara el momento aunque los dos lleven «T»: otro desfase y otra precisión', async () => {
    const db = device();
    // Las 18:00 con desfase de -06:00 son las 00:00 del día siguiente en UTC:
    // como texto quedarían antes que las 23:00 del dispositivo, y ocurrieron después.
    seedSale(db, 'con-desfase', '2026-12-24T18:00:00.123456-06:00');
    seedSale(db, 'temprano', '2026-12-24T22:59:59.999999Z');
    await createRow(db.powerSync, SALES, 'pendiente', {
      occurred_at: '2026-12-24T23:00:00.000Z',
      expected_total: '10.00',
    });

    const page = await readPage<SaleRow>(db.powerSync, SALES, PAGE);

    expect(page.results.map((sale) => sale.id)).toEqual(['con-desfase', 'pendiente', 'temprano']);
  });

  it('el id desempata y las páginas no repiten ni saltan filas', async () => {
    const db = device();
    const moment = '2026-12-24 12:00:00.000000Z';
    for (const id of ['c', 'a', 'd', 'b']) {
      seedSale(db, id, moment);
    }
    seedSale(db, 'z', '2026-12-25 12:00:00.000000Z');

    const first = await folios(db, { page: 1, pageSize: 2 });
    const second = await folios(db, { page: 2, pageSize: 2 });
    const third = await folios(db, { page: 3, pageSize: 2 });

    expect([...first, ...second, ...third]).toEqual(['Z', 'A', 'B', 'C', 'D']);
  });

  it('un orden sobre un campo que no existe no rompe la lectura: sale por id', async () => {
    const db = device();
    seedSale(db, 'b', '2026-12-24 12:00:00.000000Z');
    seedSale(db, 'a', '2026-12-23 12:00:00.000000Z');

    const page = await readPage<SaleRow>(
      db.powerSync,
      { ...SALES, order: { field: 'no_existe', descending: true } },
      PAGE,
    );

    expect(page.results.map((sale) => sale.id)).toEqual(['a', 'b']);
  });
});

describe('columnas de solo lectura', () => {
  it('entran al esquema local, también las de las hijas y lo que se consulta en otra tabla', () => {
    const schema = buildSchema(TABLES);
    const columnsOf = (name: string) =>
      schema.tables.find((table) => table.name === name)?.columns.map((column) => column.name);

    expect(columnsOf('ope_venta')).toEqual(expect.arrayContaining(['folio', 'id_estado_venta_fk']));
    expect(columnsOf('ope_venta_pago')).toEqual(expect.arrayContaining(['referencia', 'importe']));
    expect(columnsOf('ope_metodo_pago')).toEqual(expect.arrayContaining(['nombre']));
  });

  it('vienen en la fila de la lista y del detalle, con las de sus hijas', async () => {
    const db = device();
    seedSale(db, 'w-1', '2026-12-24 09:30:00.000000Z', { id_estado_venta_fk: CANCELLED });
    db.seed('ope_metodo_pago', { id: 'cash', nombre: 'Efectivo', id_estatus_fk: 1, version: 1 });
    db.seed('ope_venta_pago', {
      id: 'p-1',
      id_venta_fk: 'w-1',
      id_metodo_pago_fk: 'cash',
      importe: '58.00',
      referencia: 'AUT-9',
      id_estatus_fk: 1,
      version: 1,
    });
    const expected = {
      id: 'w-1',
      folio: 'W-1',
      state_id: CANCELLED,
      expected_total: '58.00',
      payments: [{ amount: '58.00', reference: 'AUT-9', method_name: 'Efectivo' }],
    };

    const page = await readPage<SaleRow>(db.powerSync, SALES, PAGE);
    const row = await readRow<SaleRow>(db.powerSync, SALES, 'w-1');

    expect(page.results).toHaveLength(1);
    expect(page.results[0]).toMatchObject(expected);
    expect(row).toMatchObject(expected);
  });

  it('lo que nació aquí las trae vacías hasta que baja del servidor', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, 'nueva', {
      occurred_at: '2026-12-24T19:00:00.000Z',
      expected_total: '10.00',
      payments: [{ method: 'cash', amount: '10.00' }],
    });

    const row = await readRow<SaleRow>(db.powerSync, SALES, 'nueva');

    expect(row).toMatchObject({ folio: null, state_id: null, version: null });
    expect(row?.payments).toEqual([
      expect.objectContaining({ amount: '10.00', reference: null, method_name: null }),
    ]);
  });

  it('nunca se escriben ni suben, aunque vengan en lo que se guarda', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, 'nueva', {
      occurred_at: '2026-12-24T19:00:00.000Z',
      expected_total: '10.00',
      folio: 'INVENTADO',
      state_id: CANCELLED,
      payments: [{ method: 'cash', amount: '10.00', reference: 'INVENTADA' }],
    });
    const operations = await buildOperations(db.queued[0].crud, TABLES, CLIENT_ID, db.read);

    const row = await readRow<SaleRow>(db.powerSync, SALES, 'nueva');

    expect(row).toMatchObject({ folio: null, state_id: null });
    expect(row?.payments[0].reference).toBeNull();
    expect(operations).toHaveLength(1);
    expect(operations[0].payload).toEqual({
      occurred_at: '2026-12-24T19:00:00.000Z',
      expected_total: '10.00',
      payments: [{ id: 'nueva:payments:0000', method: 'cash', amount: '10.00' }],
    });
  });

  it('editar un registro tampoco las toca', async () => {
    const db = device();
    seedSale(db, 'w-1', '2026-12-24 09:30:00.000000Z');

    await saveRow(db.powerSync, SALES, {
      id: 'w-1',
      body: { expected_total: '60.00', folio: 'OTRO', state_id: CANCELLED },
    });

    expect(await readRow<SaleRow>(db.powerSync, SALES, 'w-1')).toMatchObject({
      expected_total: '60.00',
      folio: 'W-1',
      state_id: COMPLETED,
    });
  });
});

describe('búsqueda y filtros sobre lo que solo se lee', () => {
  function seeded(): TestDatabase {
    const db = device();
    seedSale(db, 'w-1', '2026-12-21 09:00:00.000000Z');
    seedSale(db, 'w-2', '2026-12-22 09:00:00.000000Z', { id_estado_venta_fk: CANCELLED });
    seedSale(db, 't-1', '2026-12-23 09:00:00.000000Z');
    db.seed('ope_venta_pago', {
      id: 'p-1',
      id_venta_fk: 'w-1',
      importe: '58.00',
      referencia: 'AUT-77',
      id_estatus_fk: 1,
      version: 1,
    });
    return db;
  }

  it('busca por una columna de solo lectura', async () => {
    const db = seeded();

    expect(await folios(db, { search: 'W-' })).toEqual(['W-2', 'W-1']);
    expect(await folios(db, { search: 't-1' })).toEqual(['T-1']);
    expect(await folios(db, { search: 'X-' })).toEqual([]);
  });

  it('busca por una columna de solo lectura de una hija', async () => {
    expect(await folios(seeded(), { search: 'AUT-77' })).toEqual(['W-1']);
  });

  it('filtra por una columna de solo lectura, con el valor como lo manda la lista', async () => {
    const db = seeded();

    expect(await folios(db, { filters: { state_id: String(COMPLETED) } })).toEqual(['T-1', 'W-1']);
    expect(await folios(db, { filters: { state_id: String(CANCELLED) } })).toEqual(['W-2']);
  });

  it('cuenta lo que deja el filtro, no todo', async () => {
    const page = await readPage<SaleRow>(seeded().powerSync, SALES, {
      ...PAGE,
      filters: { state_id: String(CANCELLED) },
    });

    expect(page.count).toBe(1);
  });
});

describe('lo que nació aquí y todavía no baja', () => {
  async function seeded(): Promise<TestDatabase> {
    const db = device();
    seedSale(db, 'w-1', '2026-12-21 09:00:00.000000Z');
    await createRow(db.powerSync, SALES, 'por-subir', {
      occurred_at: '2026-12-24T10:00:00.000Z',
      expected_total: '10.00',
    });
    await createRow(db.powerSync, SALES, 'rechazada', {
      occurred_at: '2026-12-24T11:00:00.000Z',
      expected_total: '20.00',
    });
    await keepRejection(db.powerSync, SALES, rejection('rechazada'));
    return db;
  }

  const ids = async (db: TestDatabase, sync?: string) => {
    const filters = sync === undefined ? undefined : { [SYNC_FILTER]: sync };
    const page = await readPage<SaleRow>(db.powerSync, SALES, { ...PAGE, filters });
    return page.results.map((sale) => sale.id);
  };

  it('la fila rechazada lo dice; la que espera subir y la que ya bajó, no', async () => {
    const db = await seeded();

    const page = await readPage<SaleRow>(db.powerSync, SALES, PAGE);
    const byId = new Map(page.results.map((sale) => [sale.id, sale]));

    expect(byId.get('rechazada')?.is_rejected).toBe(true);
    expect(byId.get('por-subir')?.is_rejected).toBeUndefined();
    expect(byId.get('w-1')?.is_rejected).toBeUndefined();
    expect((await readRow<SaleRow>(db.powerSync, SALES, 'rechazada'))?.is_rejected).toBe(true);
  });

  it('el filtro separa lo que espera subir de lo que la API rechazó', async () => {
    const db = await seeded();

    expect(await ids(db)).toEqual(['rechazada', 'por-subir', 'w-1']);
    expect(await ids(db, SYNC_PENDING)).toEqual(['por-subir']);
    expect(await ids(db, SYNC_REJECTED)).toEqual(['rechazada']);
  });

  it('un valor que el filtro no conoce no filtra nada', async () => {
    expect(await ids(await seeded(), 'otro')).toEqual(['rechazada', 'por-subir', 'w-1']);
  });

  it('un rechazo ya atendido deja de marcar la fila', async () => {
    const db = await seeded();
    const [kept] = await unattendedRejections(db.powerSync, SALES);

    await markAttended(db.powerSync, kept.note);

    expect((await readRow<SaleRow>(db.powerSync, SALES, 'rechazada'))?.is_rejected).toBeUndefined();
    expect(await ids(db, SYNC_REJECTED)).toEqual([]);
    expect(await ids(db, SYNC_PENDING)).toEqual(['rechazada', 'por-subir']);
  });

  it('una venta que ya bajó no cuenta como rechazada aunque tenga una constancia vieja', async () => {
    const db = await seeded();
    await db.execute('UPDATE ope_venta SET version = 1, folio = ? WHERE id = ?', [
      'W-9',
      'rechazada',
    ]);

    expect((await readRow<SaleRow>(db.powerSync, SALES, 'rechazada'))?.is_rejected).toBeUndefined();
    expect(await ids(db, SYNC_REJECTED)).toEqual([]);
    expect(await ids(db, SYNC_PENDING)).toEqual(['por-subir']);
  });

  it('un recurso que no guarda sus rechazos no marca nada', async () => {
    const db = await seeded();
    const plain = { ...SALES, keepsRejections: false };

    expect((await readRow<SaleRow>(db.powerSync, plain, 'rechazada'))?.is_rejected).toBeUndefined();
  });
});

describe('espera de una versión más nueva', () => {
  const QUICK = { timeoutMs: 400, intervalMs: 10 };

  it('lee la versión que tiene el dispositivo, o nada si el registro no ha bajado', async () => {
    const db = device();
    seedSale(db, 'w-1', '2026-12-21 09:00:00.000000Z', { version: 3 });
    await createRow(db.powerSync, SALES, 'nueva', { expected_total: '10.00' });

    expect(await readVersion(db.powerSync, SALES, 'w-1')).toBe(3);
    expect(await readVersion(db.powerSync, SALES, 'nueva')).toBeNull();
    expect(await readVersion(db.powerSync, SALES, 'no-existe')).toBeNull();
  });

  it('termina en cuanto baja una versión mayor que la conocida', async () => {
    const db = device();
    seedSale(db, 'w-1', '2026-12-21 09:00:00.000000Z', { version: 3 });
    setTimeout(() => void db.execute('UPDATE ope_venta SET version = 4 WHERE id = ?', ['w-1']), 40);

    expect(await waitForNewerVersion(db.powerSync, SALES, 'w-1', 3, QUICK)).toBe(true);
  });

  it('la misma versión no cuenta: al vencer el tope dice que no llegó', async () => {
    const db = device();
    seedSale(db, 'w-1', '2026-12-21 09:00:00.000000Z', { version: 3 });
    const started = Date.now();

    expect(await waitForNewerVersion(db.powerSync, SALES, 'w-1', 3, QUICK)).toBe(false);
    expect(Date.now() - started).toBeGreaterThanOrEqual(QUICK.timeoutMs);
  });

  it('una versión menor tampoco cuenta', async () => {
    const db = device();
    seedSale(db, 'w-1', '2026-12-21 09:00:00.000000Z', { version: 2 });

    expect(await waitForNewerVersion(db.powerSync, SALES, 'w-1', 3, QUICK)).toBe(false);
  });

  it('sin versión conocida, basta con que el registro baje', async () => {
    const db = device();
    await createRow(db.powerSync, SALES, 'nueva', { expected_total: '10.00' });
    setTimeout(
      () => void db.execute('UPDATE ope_venta SET version = 1 WHERE id = ?', ['nueva']),
      40,
    );

    expect(await waitForNewerVersion(db.powerSync, SALES, 'nueva', null, QUICK)).toBe(true);
  });
});
