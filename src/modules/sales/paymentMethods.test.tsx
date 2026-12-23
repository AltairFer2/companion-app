/**
 * Formas de pago con la configuración real del módulo y la base del
 * dispositivo: se leen y se guardan en el dispositivo, con y sin conexión, y
 * suben por la cola. El tipo sale de un catálogo fijo de la API.
 */
import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import type { QueryClient } from '@tanstack/react-query';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { useEffect } from 'react';

import type { CatalogRow } from '@/core/api';
import { buildMenu, LOCAL_RESOURCES, ResourceListRoute } from '@/core/navigation';
import { buildOperations, SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource, modules } from '@/modules';
import { ResourceFormScreen, ResourceListScreen, resourceKeys } from '@/resources';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};
let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/',
  useLocalSearchParams: () => mockParams,
  Slot: () => null,
  Redirect: () => null,
}));

const VIEW = 'ventas.metodo_pago.ver';
const CREATE = 'ventas.metodo_pago.crear';
const UPDATE = 'ventas.metodo_pago.editar';
const DEACTIVATE = 'ventas.metodo_pago.inactivar';
const EVERYTHING = [VIEW, CREATE, UPDATE, DEACTIVATE];

const TABLE = 'ope_metodo_pago';
const LIST = 'GET /payment-methods/';
const CATALOGS = 'GET /catalogs/';
const CASH = 1;
const CARD = 2;
/** Los tipos como los entrega el catálogo fijo de la API. */
const PAYMENT_TYPES: CatalogRow[] = [
  { id: CASH, key: 'efectivo', name: 'Efectivo' },
  { id: CARD, key: 'tarjeta', name: 'Tarjeta' },
];
const withTypes: Record<string, FakeHandler> = {
  [CATALOGS]: () => ({ body: { payment_types: PAYMENT_TYPES } }),
};

const NAME = 'Caja chica';
const NAME_FIELD = 'Nombre (obligatorio)';
const TYPE_FIELD = { name: 'Tipo (obligatorio)' };
const REQUIRED = 'Este campo es obligatorio.';
const NEEDS_CONNECTION = /se descargan con conexión/;

const LOCAL_TABLES = LOCAL_RESOURCES.map(([, local]) => local);
const TOKEN: Record<string, FakeHandler> = {
  'POST /sync/token/': () => ({
    body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
  }),
};

function paymentMethods() {
  const found = findResource('sales', 'payment-methods');
  if (!found) {
    throw new Error('El recurso de formas de pago no está registrado.');
  }
  return found;
}

/** La base del dispositivo con una forma de pago ya bajada. */
function deviceWithMethod(connected: boolean): TestDatabase {
  const db = new TestDatabase(LOCAL_TABLES);
  db.seed(TABLE, {
    id: 'method-1',
    nombre: NAME,
    id_tipo_metodo_pago_fk: CASH,
    id_estatus_fk: 1,
    version: 1,
  });
  db.emitStatus({ connected });
  return db;
}

const list = () => {
  const { resource, basePath } = paymentMethods();
  return <ResourceListScreen basePath={basePath} config={resource} />;
};
const form = (id?: string) => {
  const { resource, basePath } = paymentMethods();
  return <ResourceFormScreen basePath={basePath} config={resource} id={id} />;
};

let client: QueryClient | null = null;

/** Deja avisar que la base local cambió, como hace la app cuando baja algo. */
function CacheProbe() {
  const current = useQueryClient();
  useEffect(() => {
    client = current;
  }, [current]);
  return null;
}

async function renderMethods(
  ui: ReactElement,
  db: TestDatabase,
  permissions: string[],
  routes: Record<string, FakeHandler> = withTypes,
) {
  const { store, api } = await createSignedInStore(permissions, { ...TOKEN, ...routes });
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={() => db.opened()}
      resources={LOCAL_RESOURCES}
    >
      <CacheProbe />
      {ui}
    </SyncProvider>,
    store,
  );
  return { api, store };
}

const stored = (db: TestDatabase) =>
  db.getAll<{ id: string; name: string; type: number | null; status: number }>(
    `SELECT id, nombre AS name, id_tipo_metodo_pago_fk AS type, id_estatus_fk AS status
       FROM ${TABLE} ORDER BY nombre`,
  );

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

async function chooseType(label: string): Promise<void> {
  await fireEvent.press(screen.getByRole('combobox', TYPE_FIELD));
  await fireEvent.press(await screen.findByRole('radio', { name: label }));
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockParams = {};
  client = null;
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('formas de pago en el menú y en sus rutas', () => {
  it('aparecen en el menú de quien puede consultarlas, y solo de él', () => {
    const entryFor = (permissions: string[]) =>
      buildMenu(modules, (permission) => permissions.includes(permission)).find(
        ({ key }) => key === 'sales/payment-methods',
      );

    expect(entryFor([VIEW])).toMatchObject({
      label: 'Formas de pago',
      href: '/sales/payment-methods',
    });
    expect(entryFor([CREATE, UPDATE, DEACTIVATE])).toBeUndefined();
  });

  it('viven en el dispositivo, con el nombre y el tipo del contrato y nada más', () => {
    expect(paymentMethods().resource.local).toEqual({
      table: TABLE,
      fields: {
        name: { column: 'nombre', type: 'text' },
        payment_type_id: { column: 'id_tipo_metodo_pago_fk', type: 'integer' },
      },
      seededOnList: true,
    });
  });
});

describe('permisos de formas de pago', () => {
  beforeEach(() => {
    mockParams = { module: 'sales', resource: 'payment-methods' };
  });

  it.each([
    ['con conexión', true],
    ['sin conexión', false],
  ])('sin permiso de consultar, %s no se pide ni se muestra nada', async (_case, connected) => {
    const { api } = await renderMethods(<ResourceListRoute />, deviceWithMethod(connected), []);

    expect(await screen.findByText('No disponible')).toBeOnTheScreen();
    await settle();
    expect(screen.queryByText(NAME)).toBeNull();
    expect(api.requestsTo(LIST)).toHaveLength(0);
  });

  it('con solo el permiso de consultar no se ofrece crear, editar ni inactivar', async () => {
    await renderMethods(<ResourceListRoute />, deviceWithMethod(false), [VIEW]);

    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Nuev[oa] forma de pago$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: `Editar ${NAME}` })).toBeNull();
    expect(screen.queryByRole('button', { name: `Inactivar ${NAME}` })).toBeNull();
  });

  it('con sus permisos se ofrece crear, editar e inactivar, nunca borrar', async () => {
    await renderMethods(<ResourceListRoute />, deviceWithMethod(false), EVERYTHING);

    expect(await screen.findByRole('button', { name: `Editar ${NAME}` })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Nuev[oa] forma de pago$/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `Inactivar ${NAME}` })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /borrar|eliminar/i })).toBeNull();
  });
});

describe('formas de pago en el dispositivo', () => {
  it('sin conexión la lista sale del dispositivo, con el nombre del tipo, y no habla con la API', async () => {
    const { api } = await renderMethods(list(), deviceWithMethod(false), EVERYTHING);

    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    expect(await screen.findByText('Efectivo')).toBeOnTheScreen();
    expect(api.requestsTo(LIST)).toHaveLength(0);
  });

  it('con conexión también sale del dispositivo, y se pide a la API una vez para que dé de alta las iniciales', async () => {
    const { api } = await renderMethods(list(), deviceWithMethod(true), EVERYTHING, {
      ...withTypes,
      [LIST]: () => ({
        body: { count: 1, results: [{ id: 'api-1', name: 'De la API', payment_type_id: CARD }] },
      }),
    });

    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    await waitFor(() => expect(api.requestsTo(LIST)).toHaveLength(1));
    await settle();
    // La respuesta no se muestra: lo que haya dado de alta la API baja por sincronización.
    expect(screen.queryByText('De la API')).toBeNull();
    expect(api.requestsTo(LIST)).toHaveLength(1);
  });

  it('un alta se guarda en el dispositivo con su nombre y su tipo', async () => {
    const db = deviceWithMethod(false);
    const { api } = await renderMethods(form(), db, EVERYTHING);

    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), 'Terminal');
    await chooseType('Tarjeta');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () =>
      expect((await stored(db)).map(({ name, type, status }) => ({ name, type, status }))).toEqual([
        { name: NAME, type: CASH, status: 1 },
        { name: 'Terminal', type: CARD, status: 1 },
      ]),
    );
    expect(api.requestsTo('POST /payment-methods/')).toHaveLength(0);
  });

  it('sin nombre o sin tipo no se guarda nada', async () => {
    const db = deviceWithMethod(false);
    await renderMethods(form(), db, EVERYTHING);

    await screen.findByLabelText(NAME_FIELD);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findAllByText(REQUIRED)).toHaveLength(2);

    await fireEvent.changeText(screen.getByLabelText(NAME_FIELD), 'Terminal');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getAllByText(REQUIRED)).toHaveLength(1));
    await settle();
    expect(await stored(db)).toHaveLength(1);
  });

  it('un nombre más largo que el del contrato no se guarda', async () => {
    const db = deviceWithMethod(false);
    await renderMethods(form('method-1'), db, EVERYTHING);

    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), 'x'.repeat(61));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await settle();

    expect(await stored(db)).toEqual([{ id: 'method-1', name: NAME, type: CASH, status: 1 }]);
  });

  it('una edición cambia el registro en el dispositivo y anota la versión que se conocía', async () => {
    const db = deviceWithMethod(false);
    const { api } = await renderMethods(form('method-1'), db, EVERYTHING);

    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), 'Caja principal');
    await chooseType('Tarjeta');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () =>
      expect(await stored(db)).toEqual([
        { id: 'method-1', name: 'Caja principal', type: CARD, status: 1 },
      ]),
    );
    const [row] = await db.getAll<{ metadata: string }>(
      `SELECT _metadata AS metadata FROM ${TABLE} WHERE id = 'method-1'`,
    );
    expect(JSON.parse(row.metadata)).toEqual({ version: 1 });
    expect(api.requestsTo('PATCH /payment-methods/method-1/')).toHaveLength(0);
  });

  it('inactivar no borra: cambia el estatus en el dispositivo', async () => {
    const db = deviceWithMethod(false);
    const { api } = await renderMethods(list(), db, EVERYTHING);

    await fireEvent.press(await screen.findByRole('button', { name: `Inactivar ${NAME}` }));
    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar' }));

    await waitFor(async () =>
      expect(await stored(db)).toEqual([{ id: 'method-1', name: NAME, type: CASH, status: 2 }]),
    );
    expect(api.requestsTo('DELETE /payment-methods/method-1/')).toHaveLength(0);
  });
});

describe('el catálogo de tipos al abrir sin conexión', () => {
  // La app abrió sin red: el catálogo de tipos no se pudo descargar.
  beforeEach(() => onlineManager.setOnline(false));
  afterEach(() => onlineManager.setOnline(true));

  it('un alta avisa que los tipos se descargan con conexión y no se guarda sin tipo', async () => {
    const db = deviceWithMethod(false);
    await renderMethods(form(), db, EVERYTHING);

    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), 'Terminal');
    expect(screen.getByText(NEEDS_CONNECTION)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText(REQUIRED)).toBeOnTheScreen();
    await settle();
    expect(await stored(db)).toHaveLength(1);
  });

  it('una edición del nombre conserva el tipo que ya tenía', async () => {
    const db = deviceWithMethod(false);
    await renderMethods(form('method-1'), db, EVERYTHING);

    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), 'Caja principal');
    expect(screen.getByText(NEEDS_CONNECTION)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () =>
      expect(await stored(db)).toEqual([
        { id: 'method-1', name: 'Caja principal', type: CASH, status: 1 },
      ]),
    );
  });

  it('con los tipos ya descargados no hay aviso', async () => {
    onlineManager.setOnline(true);
    await renderMethods(form('method-1'), deviceWithMethod(false), EVERYTHING);

    await screen.findByLabelText(NAME_FIELD);
    await settle();
    expect(screen.queryByText(NEEDS_CONNECTION)).toBeNull();
  });
});

describe('lo capturado en el formulario al reconectar', () => {
  it('al volver la conexión se conserva lo escrito y se pueden elegir los tipos', async () => {
    onlineManager.setOnline(false);
    const db = deviceWithMethod(false);
    try {
      await renderMethods(form('method-1'), db, EVERYTHING);
      await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), 'Caja principal');
      expect(screen.getByText(NEEDS_CONNECTION)).toBeOnTheScreen();

      await act(async () => {
        onlineManager.setOnline(true);
        db.emitStatus({ connected: true });
      });

      await waitFor(() => expect(screen.queryByText(NEEDS_CONNECTION)).toBeNull());
      expect(screen.getByLabelText(NAME_FIELD)).toHaveDisplayValue('Caja principal');
      await chooseType('Tarjeta');
      await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
      await waitFor(async () =>
        expect(await stored(db)).toEqual([
          { id: 'method-1', name: 'Caja principal', type: CARD, status: 1 },
        ]),
      );
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('si al reconectar baja una versión más nueva del registro, lo escrito no se pierde', async () => {
    const db = deviceWithMethod(false);
    await renderMethods(form('method-1'), db, EVERYTHING);
    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), 'Caja principal');

    // La sincronización deja en el dispositivo lo que otra persona cambió.
    await db.execute(
      `UPDATE ${TABLE} SET nombre = 'Caja de otra persona', id_tipo_metodo_pago_fk = ?, version = 2
        WHERE id = 'method-1'`,
      [CARD],
    );
    await act(async () => {
      db.emitStatus({ connected: true });
      await client?.invalidateQueries({ queryKey: resourceKeys.root });
    });

    // Lo que la persona no tocó sí se actualiza; su nombre se queda.
    await waitFor(() =>
      expect(screen.getByRole('combobox', TYPE_FIELD)).toHaveAccessibilityValue({
        text: 'Tarjeta',
      }),
    );
    expect(screen.getByLabelText(NAME_FIELD)).toHaveDisplayValue('Caja principal');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(async () =>
      expect((await stored(db))[0]).toMatchObject({ name: 'Caja principal', type: CARD }),
    );
    const [row] = await db.getAll<{ metadata: string }>(
      `SELECT _metadata AS metadata FROM ${TABLE} WHERE id = 'method-1'`,
    );
    expect(JSON.parse(row.metadata)).toEqual({ version: 2 });
  });
});

describe('lo que sube de una forma de pago', () => {
  const CLIENT_ID = 'cliente-1';

  function entry(
    op: UpdateType,
    opData: Record<string, unknown>,
    clientId: number,
    metadata?: string,
  ): CrudEntry {
    return { table: TABLE, id: 'method-1', op, opData, clientId, metadata } as CrudEntry;
  }

  const operationsFor = (db: TestDatabase, entries: CrudEntry[]) =>
    buildOperations(entries, LOCAL_TABLES, CLIENT_ID, db.read);

  it('un alta sube el nombre y el tipo', async () => {
    const db = deviceWithMethod(false);
    const operations = await operationsFor(db, [
      entry(UpdateType.PUT, { nombre: NAME, id_tipo_metodo_pago_fk: CASH }, 1),
    ]);

    expect(operations).toEqual([
      {
        key: `${CLIENT_ID}:1`,
        table: TABLE,
        action: 'create',
        id: 'method-1',
        payload: { name: NAME, payment_type_id: CASH },
      },
    ]);
  });

  it('una edición sube solo lo que cambió, con la versión que se conocía', async () => {
    const db = deviceWithMethod(false);
    const renamed = await operationsFor(db, [
      entry(UpdateType.PATCH, { nombre: 'Caja principal' }, 2, '{"version":1}'),
    ]);
    const retyped = await operationsFor(db, [
      entry(UpdateType.PATCH, { id_tipo_metodo_pago_fk: CARD }, 3, '{"version":2}'),
    ]);

    expect(renamed).toEqual([
      expect.objectContaining({
        action: 'update',
        id: 'method-1',
        payload: { name: 'Caja principal', version: 1 },
      }),
    ]);
    expect(retyped).toEqual([
      expect.objectContaining({ action: 'update', payload: { payment_type_id: CARD, version: 2 } }),
    ]);
  });

  it('una inactivación sube como inactivación, con su versión', async () => {
    const db = deviceWithMethod(false);
    const operations = await operationsFor(db, [
      entry(UpdateType.PATCH, { id_estatus_fk: 2 }, 4, '{"version":3}'),
    ]);

    expect(operations).toEqual([
      expect.objectContaining({ action: 'deactivate', id: 'method-1', payload: { version: 3 } }),
    ]);
  });
});
