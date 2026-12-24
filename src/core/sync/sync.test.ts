import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';

import { findResource, modules } from '@/modules';

import { deactivateRow, readPage, readRow, saveRow } from './localData';
import { fromLocalRow, toApiPayload, toLocalColumns } from './rows';
import { buildSchema } from './schema';
import { TestDatabase } from './testDatabase';
import type { LocalTable } from './types';
import { buildOperations } from './upload';

// Las entradas de la cola se escriben a mano, con la forma que les da PowerSync.

const PRODUCTS: LocalTable = {
  table: 'ope_producto',
  fields: {
    name: { column: 'nombre', type: 'text' },
    brand: { column: 'id_marca_fk', type: 'text' },
    unit_id: { column: 'id_unidad_medida_fk', type: 'integer' },
    tracks_inventory: { column: 'controla_inventario', type: 'boolean' },
  },
  search: ['name'],
  children: {
    variants: {
      kind: 'rows',
      table: 'ope_variante',
      parentColumn: 'id_producto_fk',
      fields: {
        name: { column: 'nombre', type: 'text' },
        price: { column: 'precio', type: 'text' },
      },
    },
    tax_ids: {
      kind: 'ids',
      table: 'ope_producto_impuesto',
      parentColumn: 'id_producto_fk',
      valueColumn: 'id_impuesto_fk',
    },
  },
  lookups: { brand_name: { table: 'ope_marca', key: 'id_marca_fk', column: 'nombre' } },
  derived: { has_brand: (row) => row.brand !== null },
};

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};

const TABLES = [PRODUCTS, BRANDS];
const CLIENT_ID = 'cliente-1';

function entry(
  table: string,
  id: string,
  op: UpdateType,
  opData: Record<string, unknown>,
  clientId: number,
  metadata?: string,
): CrudEntry {
  return { table, id, op, opData, clientId, metadata } as CrudEntry;
}

const BRAND_ID = 'marca-1';
const PRODUCT_ID = 'producto-1';

function seedProduct(db: TestDatabase): void {
  db.seed('ope_marca', { id: BRAND_ID, nombre: 'Norma', id_estatus_fk: 1, version: 1 });
  db.seed('ope_producto', {
    id: PRODUCT_ID,
    nombre: 'Cuaderno',
    id_marca_fk: BRAND_ID,
    id_unidad_medida_fk: 1,
    controla_inventario: 1,
    id_estatus_fk: 1,
    version: 4,
    creado_en: '2026-12-01T10:00:00Z',
    actualizado_en: '2026-12-02T10:00:00Z',
  });
  db.seed('ope_variante', {
    id: 'variante-1',
    id_producto_fk: PRODUCT_ID,
    nombre: 'Rayas',
    precio: '35.00',
    id_estatus_fk: 1,
    version: 1,
  });
  db.seed('ope_producto_impuesto', {
    id: 'impuesto-1',
    id_producto_fk: PRODUCT_ID,
    id_impuesto_fk: 'iva',
    id_estatus_fk: 1,
    version: 1,
  });
}

describe('conversión de filas', () => {
  it('entrega la fila local con la forma de la API', () => {
    const row = { id: 'a', nombre: 'Lápiz', controla_inventario: 0, id_estatus_fk: 1, version: 2 };
    expect(fromLocalRow(PRODUCTS.fields, row)).toMatchObject({
      id: 'a',
      is_active: true,
      name: 'Lápiz',
      tracks_inventory: false,
      version: 2,
      brand: null,
    });
  });

  it('solo convierte lo capturado, y lo vacío queda en nulo', () => {
    expect(
      toLocalColumns(PRODUCTS.fields, { name: 'Pluma', brand: '', tracks_inventory: true }),
    ).toEqual({ nombre: 'Pluma', id_marca_fk: null, controla_inventario: 1 });
  });

  it('no sube columnas que la API maneja por su cuenta', () => {
    expect(
      toApiPayload(PRODUCTS.fields, { nombre: 'Pluma', id_estatus_fk: 2, version: 3, unit: 1 }),
    ).toEqual({ name: 'Pluma' });
  });
});

describe('esquema local', () => {
  it('junta las columnas de cada tabla y guarda la versión con los cambios', () => {
    const schema = buildSchema(TABLES);
    const byName = new Map(schema.tables.map((table) => [table.name, table]));
    expect([...byName.keys()].sort()).toEqual([
      'local_envio_pendiente',
      'local_paso_a_cifrada',
      'local_rechazo',
      'local_rechazo_por_atender',
      'local_version_aceptada',
      'ope_marca',
      'ope_producto',
      'ope_producto_impuesto',
      'ope_variante',
    ]);
    // Lo que la cola guarda para sí no baja ni sube.
    expect(byName.get('local_envio_pendiente')?.localOnly).toBe(true);
    expect(byName.get('local_version_aceptada')?.localOnly).toBe(true);
    expect(byName.get('local_rechazo_por_atender')?.localOnly).toBe(true);
    expect(byName.get('ope_producto')?.localOnly).toBe(false);
    const products = byName.get('ope_producto');
    expect(products?.trackMetadata).toBe(true);
    expect(products?.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        'nombre',
        'id_marca_fk',
        'controla_inventario',
        'id_estatus_fk',
        'version',
      ]),
    );
    expect(byName.get('ope_marca')?.columns.map((column) => column.name)).toContain('nombre');
    expect(byName.get('ope_producto_impuesto')?.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining(['id_producto_fk', 'id_impuesto_fk']),
    );
  });
});

describe('lectura local', () => {
  it('lee el registro con sus hijas, el nombre de su marca y sus derivados', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    const product = await readRow<Record<string, unknown>>(db.powerSync, PRODUCTS, PRODUCT_ID);
    expect(product).toMatchObject({
      name: 'Cuaderno',
      brand_name: 'Norma',
      has_brand: true,
      tracks_inventory: true,
      version: 4,
      tax_ids: ['iva'],
    });
    expect(product?.variants).toEqual([
      expect.objectContaining({ id: 'variante-1', name: 'Rayas', price: '35.00' }),
    ]);
  });

  it('pagina solo lo activo y busca por nombre', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    db.seed('ope_producto', { id: 'producto-2', nombre: 'Lápiz', id_estatus_fk: 1, version: 1 });
    db.seed('ope_producto', {
      id: 'producto-3',
      nombre: 'Lápiz rojo',
      id_estatus_fk: 2,
      version: 1,
    });

    const all = await readPage(db.powerSync, PRODUCTS, { page: 1, pageSize: 1 });
    expect(all.count).toBe(2);
    expect(all.next).not.toBeNull();

    const found = await readPage<{ name: string }>(db.powerSync, PRODUCTS, {
      page: 1,
      pageSize: 10,
      search: 'lápiz',
    });
    expect(found.results.map((product) => product.name)).toEqual(['Lápiz']);
    expect(found.next).toBeNull();
  });

  it('busca también en un campo de las hijas activas', async () => {
    const bySku: LocalTable = {
      table: 'ope_producto',
      fields: { name: { column: 'nombre', type: 'text' } },
      // Un campo o una hija que no se declaró no se compara.
      search: ['name', 'variants.sku', 'variants.barcode', 'batches.code', 'color'],
      children: {
        variants: {
          kind: 'rows',
          table: 'ope_variante',
          parentColumn: 'id_producto_fk',
          fields: { sku: { column: 'sku', type: 'text' } },
        },
      },
    };
    const db = new TestDatabase([bySku]);
    const product = (id: string, nombre: string) =>
      db.seed('ope_producto', { id, nombre, id_estatus_fk: 1, version: 1 });
    const variant = (id: string, producto: string, sku: string, estatus = 1) =>
      db.seed('ope_variante', { id, id_producto_fk: producto, sku, id_estatus_fk: estatus });
    product('producto-1', 'Cuaderno');
    product('producto-2', 'Lápiz');
    product('producto-3', 'Goma');
    variant('variante-1', 'producto-1', 'CUA-100');
    variant('variante-2', 'producto-2', 'LAP-200');
    variant('variante-3', 'producto-3', 'LAP-300', 2);
    const names = async (search: string) =>
      (
        await readPage<{ name: string }>(db.powerSync, bySku, { page: 1, pageSize: 10, search })
      ).results.map((row) => row.name);

    await expect(names('LAP-')).resolves.toEqual(['Lápiz']);
    await expect(names('cua')).resolves.toEqual(['Cuaderno']);
    await expect(names('100')).resolves.toEqual(['Cuaderno']);
    await expect(names('XYZ')).resolves.toEqual([]);
  });

  it('un registro inactivo no se encuentra', async () => {
    const db = new TestDatabase(TABLES);
    db.seed('ope_marca', { id: BRAND_ID, nombre: 'Norma', id_estatus_fk: 2, version: 1 });
    await expect(readRow(db.powerSync, BRANDS, BRAND_ID)).resolves.toBeNull();
  });
});

describe('escritura local', () => {
  it('crea un registro activo con sus hijas', async () => {
    const db = new TestDatabase(TABLES);
    const id = await saveRow(db.powerSync, PRODUCTS, {
      body: { name: 'Borrador', variants: [{ name: 'Blanco', price: '8.00' }], tax_ids: ['iva'] },
    });
    const product = await readRow<Record<string, unknown>>(db.powerSync, PRODUCTS, id);
    expect(product).toMatchObject({ name: 'Borrador', is_active: true, tax_ids: ['iva'] });
    expect(product?.variants).toEqual([expect.objectContaining({ name: 'Blanco', price: '8.00' })]);
  });

  it('al editar guarda la versión que tenía y sincroniza la lista de hijas', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    await saveRow(db.powerSync, PRODUCTS, {
      id: PRODUCT_ID,
      body: {
        name: 'Cuaderno profesional',
        variants: [{ name: 'Cuadros', price: '40.00' }],
        tax_ids: [],
      },
    });
    const [row] = await db.getAll<Record<string, unknown>>(
      'SELECT nombre, _metadata FROM ope_producto WHERE id = ?',
      [PRODUCT_ID],
    );
    expect(row).toEqual(
      expect.objectContaining({ nombre: 'Cuaderno profesional', _metadata: '{"version":4}' }),
    );
    // La presentación anterior y el impuesto quitado se inactivan: nada se borra.
    const variants = await db.getAll<{ nombre: string; id_estatus_fk: number }>(
      'SELECT nombre, id_estatus_fk FROM ope_variante ORDER BY id_estatus_fk',
    );
    expect(variants.map((variant) => [variant.nombre, variant.id_estatus_fk])).toEqual([
      ['Cuadros', 1],
      ['Rayas', 2],
    ]);
    const taxes = await db.getAll<{ id_estatus_fk: number }>(
      'SELECT id_estatus_fk FROM ope_producto_impuesto',
    );
    expect(taxes).toEqual([expect.objectContaining({ id_estatus_fk: 2 })]);
  });

  it('inactiva en vez de borrar', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    await deactivateRow(db.powerSync, BRANDS, BRAND_ID);
    const rows = await db.getAll<{ id_estatus_fk: number }>('SELECT id_estatus_fk FROM ope_marca');
    expect(rows).toEqual([expect.objectContaining({ id_estatus_fk: 2 })]);
  });

  it('si algo falla no queda nada a medias', async () => {
    const db = new TestDatabase(TABLES);
    const broken: LocalTable = {
      ...PRODUCTS,
      children: { variants: { kind: 'rows', table: 'no_existe', parentColumn: 'x', fields: {} } },
    };
    await expect(
      saveRow(db.powerSync, broken, { body: { name: 'Regla', variants: [{}] } }),
    ).rejects.toThrow();
    await expect(db.getAll('SELECT id FROM ope_producto')).resolves.toEqual([]);
  });
});

describe('subida de la cola', () => {
  it('un alta viaja completa, con todas sus hijas', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    const operations = await buildOperations(
      [
        entry(
          'ope_producto',
          PRODUCT_ID,
          UpdateType.PUT,
          { nombre: 'Cuaderno', controla_inventario: 1 },
          7,
        ),
        entry(
          'ope_variante',
          'variante-1',
          UpdateType.PUT,
          { id_producto_fk: PRODUCT_ID, nombre: 'Rayas' },
          8,
        ),
      ],
      TABLES,
      CLIENT_ID,
      db.read,
    );
    expect(operations).toEqual([
      {
        key: `${CLIENT_ID}:7`,
        table: 'ope_producto',
        action: 'create',
        id: PRODUCT_ID,
        payload: {
          name: 'Cuaderno',
          tracks_inventory: true,
          variants: [{ id: 'variante-1', name: 'Rayas', price: '35.00' }],
          tax_ids: ['iva'],
        },
      },
    ]);
  });

  it('un cambio lleva la versión que conocía la app y solo las hijas que cambiaron', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    const operations = await buildOperations(
      [
        entry(
          'ope_producto',
          PRODUCT_ID,
          UpdateType.PATCH,
          { nombre: 'Cuaderno 2' },
          3,
          '{"version":4}',
        ),
        // La hija no trae el padre en el cambio: se busca en la base.
        entry('ope_variante', 'variante-1', UpdateType.PATCH, { precio: '36.00' }, 4),
      ],
      TABLES,
      CLIENT_ID,
      db.read,
    );
    expect(operations).toEqual([
      expect.objectContaining({
        key: `${CLIENT_ID}:3`,
        action: 'update',
        payload: {
          name: 'Cuaderno 2',
          variants: [{ id: 'variante-1', name: 'Rayas', price: '35.00' }],
          version: 4,
        },
      }),
    ]);
  });

  it('si solo cambiaron las hijas, la versión sale de la fila local', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    const operations = await buildOperations(
      [
        entry(
          'ope_producto_impuesto',
          'impuesto-2',
          UpdateType.PUT,
          { id_producto_fk: PRODUCT_ID },
          9,
        ),
      ],
      TABLES,
      CLIENT_ID,
      db.read,
    );
    expect(operations).toEqual([
      expect.objectContaining({ action: 'update', payload: { tax_ids: ['iva'], version: 4 } }),
    ]);
  });

  it('una inactivación solo manda la versión', async () => {
    const db = new TestDatabase(TABLES);
    seedProduct(db);
    const operations = await buildOperations(
      [entry('ope_marca', BRAND_ID, UpdateType.PATCH, { id_estatus_fk: 2 }, 5, '{"version":1}')],
      TABLES,
      CLIENT_ID,
      db.read,
    );
    expect(operations).toEqual([
      {
        key: `${CLIENT_ID}:5`,
        table: 'ope_marca',
        action: 'deactivate',
        id: BRAND_ID,
        payload: { version: 1 },
      },
    ]);
  });

  it('los borrados y las tablas que nadie declara no se suben', async () => {
    const db = new TestDatabase(TABLES);
    const operations = await buildOperations(
      [
        entry('ope_marca', BRAND_ID, UpdateType.DELETE, {}, 1),
        entry('ope_cliente', 'c-1', UpdateType.PUT, { nombre: 'Ana' }, 2),
      ],
      TABLES,
      CLIENT_ID,
      db.read,
    );
    expect(operations).toEqual([]);
  });

  it('el costo de una presentación sin capturar no viaja, pero un costo 0 sí', async () => {
    // Regresión: la API no acepta `cost: null` y rechazaba el alta de un producto sin costo.
    const products = findResource('catalog', 'products')?.resource.local;
    if (!products) {
      throw new Error('El catálogo no declara su tabla local de productos.');
    }
    const tables = modules.flatMap((module) =>
      module.resources.flatMap((resource) => (resource.local ? [resource.local] : [])),
    );
    const db = new TestDatabase(tables);
    // El cuerpo que arma el formulario: un costo vacío no se envía.
    const id = await saveRow(db.powerSync, products, {
      body: {
        name: 'Regla',
        unit_id: 1,
        variants: [
          { price: '12.00', name: null, sku: null },
          { price: '30.00', cost: '0.0000', name: 'Caja', sku: null },
        ],
      },
    });
    const variantIds = await db.read('SELECT id FROM ope_variante WHERE id_producto_fk = ?', [id]);
    const operations = await buildOperations(
      [
        entry('ope_producto', id, UpdateType.PUT, { nombre: 'Regla' }, 1),
        ...variantIds.map((row, index) =>
          entry('ope_variante', String(row.id), UpdateType.PUT, { id_producto_fk: id }, index + 2),
        ),
      ],
      tables,
      CLIENT_ID,
      db.read,
    );

    const sent = operations[0]?.payload?.variants as Record<string, unknown>[];
    const withoutCost = sent.find((variant) => variant.price === '12.00');
    const zeroCost = sent.find((variant) => variant.price === '30.00');
    expect(withoutCost).not.toHaveProperty('cost');
    expect(withoutCost).toMatchObject({ name: null, sku: null });
    expect(zeroCost).toMatchObject({ cost: '0.0000', name: 'Caja', sku: null });
  });
});
