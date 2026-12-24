/**
 * Clientes con la base del dispositivo, con la configuración real del módulo.
 * El dispositivo guarda solo el nombre: el teléfono y el correo se piden a la
 * API con conexión y nunca se guardan, se suben en la cola ni se quedan a la
 * vista cuando la conexión se pierde, se deja la pantalla o cambia la sesión.
 */
import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Profiler, useEffect, useState } from 'react';

import type { Schemas } from '@/core/api';
import { LOCAL_RESOURCES, ResourceListRoute } from '@/core/navigation';
import { buildOperations, SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import { createGrant, createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';
import { ResourceDetailScreen, ResourceFormScreen, ResourceListScreen } from '@/resources';
import { Button } from '@/ui';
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

const VIEW = 'clientes.cliente.ver';
const CREATE = 'clientes.cliente.crear';
const UPDATE = 'clientes.cliente.editar';
const DEACTIVATE = 'clientes.cliente.inactivar';
const CONFIGURE_CREDIT = 'clientes.credito.configurar';
const VIEW_SALES = 'ventas.venta.ver';
const VIEW_CREDITS = 'finanzas.credito.ver';
const EVERYTHING = [VIEW, CREATE, UPDATE, DEACTIVATE, CONFIGURE_CREDIT, VIEW_SALES, VIEW_CREDITS];

const LIST = 'GET /customers/';
const ROW = 'GET /customers/customer-1/';
const PATCH = 'PATCH /customers/customer-1/';
const SUMMARY = 'GET /sales/customer-summary/';
const CREDITS = 'GET /credits/';

const NAME = 'Rosa Pérez';
const PHONE = '5512345678';
const EMAIL = 'rosa@example.com';
const OTHER_NAME = 'Luis Gómez';
const NAME_FIELD = 'Nombre (obligatorio)';
/**
 * Lo que la tabla del dispositivo tiene además del nombre: nada del contacto. Si
 * es VIP y su descuento bajan para calcular la venta sin conexión, y solo se leen.
 */
const DEVICE_COLUMNS = [
  '_metadata',
  'actualizado_en',
  'creado_en',
  'es_vip',
  'id',
  'id_estatus_fk',
  'nombre',
  'porcentaje_descuento',
  'version',
];

const ROSA: Schemas['Customer'] = {
  id: 'customer-1',
  version: 1,
  is_active: true,
  created_at: '2026-12-18T10:00:00-06:00',
  updated_at: '2026-12-18T10:00:00-06:00',
  name: NAME,
  phone: PHONE,
  email: EMAIL,
  accepts_whatsapp: true,
  accepted_whatsapp_at: '2026-12-18T10:00:00-06:00',
  credit_enabled: false,
  credit_limit: '0.00',
  credit_rate: '0.00',
  is_vip: false,
  discount_rate: '0.00',
  notes: null,
};
const LUIS: Schemas['Customer'] = { ...ROSA, id: 'customer-2', name: OTHER_NAME, phone: null };

const LOCAL_TABLES = LOCAL_RESOURCES.map(([, local]) => local);
const TOKEN: Record<string, FakeHandler> = {
  'POST /sync/token/': () => ({
    body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
  }),
};

function page(results: Schemas['Customer'][]) {
  return { body: { count: results.length, results } };
}

function customersResource() {
  const found = findResource('customers', 'customers');
  if (!found) {
    throw new Error('El recurso de clientes no está registrado.');
  }
  return found;
}

/** La base del dispositivo con Rosa ya bajada: solo su nombre. */
function deviceWithRosa(connected: boolean, label?: string): TestDatabase {
  const db = new TestDatabase(LOCAL_TABLES, label);
  db.seed('ope_cliente', { id: 'customer-1', nombre: NAME, id_estatus_fk: 1, version: 1 });
  db.emitStatus({ connected });
  return db;
}

const list = () => {
  const { resource, basePath } = customersResource();
  return <ResourceListScreen basePath={basePath} config={resource} />;
};
const detail = () => {
  const { resource, basePath } = customersResource();
  return <ResourceDetailScreen basePath={basePath} config={resource} id="customer-1" />;
};
const form = (id?: string) => {
  const { resource, basePath } = customersResource();
  return <ResourceFormScreen basePath={basePath} config={resource} id={id} />;
};

let client: QueryClient | null = null;

/** Deja ver qué conserva el caché de la sesión. */
function CacheProbe() {
  const current = useQueryClient();
  useEffect(() => {
    client = current;
  }, [current]);
  return null;
}

function cachedCustomers(): number {
  return client?.getQueryCache().findAll({ queryKey: ['resource', '/customers/'] }).length ?? -1;
}

async function renderCustomers(
  ui: ReactElement,
  db: TestDatabase,
  permissions: string[],
  routes: Record<string, FakeHandler> = {},
  onRender: () => void = () => undefined,
) {
  const { store, api } = await createSignedInStore(permissions, { ...TOKEN, ...routes });
  await renderWithApp(
    <Profiler id="clientes" onRender={onRender}>
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={() => db.opened()}
        resources={LOCAL_RESOURCES}
      >
        <CacheProbe />
        {ui}
      </SyncProvider>
    </Profiler>,
    store,
  );
  return { api, store };
}

const savedNames = (db: TestDatabase) =>
  db.getAll<{ id: string; name: string; status: number }>(
    'SELECT id, nombre AS name, id_estatus_fk AS status FROM ope_cliente ORDER BY nombre',
  );

/** Un rato para que llegue lo que venía en camino. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

function expectNoContacts(): void {
  expect(screen.queryByText(PHONE)).toBeNull();
  expect(screen.queryByText(EMAIL)).toBeNull();
  expect(screen.queryByDisplayValue(PHONE)).toBeNull();
  expect(screen.queryByDisplayValue(EMAIL)).toBeNull();
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockParams = {};
  client = null;
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('clientes sin conexión', () => {
  it('la lista muestra solo el nombre, lo avisa y no habla con la API', async () => {
    const { api } = await renderCustomers(list(), deviceWithRosa(false), EVERYTHING);

    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    expect(screen.getByTestId('resource-device-only')).toBeOnTheScreen();
    for (const column of ['Teléfono', 'Correo', 'WhatsApp', 'Crédito', 'VIP']) {
      expect(screen.queryByText(column)).toBeNull();
    }
    expectNoContacts();
    expect(api.requestsTo(LIST)).toHaveLength(0);
  });

  it('el detalle muestra solo el nombre y no pide el consumo ni los créditos', async () => {
    const { api } = await renderCustomers(detail(), deviceWithRosa(false), EVERYTHING);

    expect(await screen.findByRole('heading', { name: NAME })).toBeOnTheScreen();
    expect(screen.getByTestId('resource-device-only')).toBeOnTheScreen();
    for (const label of ['Teléfono', 'Correo', 'Consumo en el negocio', 'Sus créditos']) {
      expect(screen.queryByText(label)).toBeNull();
    }
    expect(api.requestsTo(ROW)).toHaveLength(0);
    expect(api.requestsTo(SUMMARY)).toHaveLength(0);
    expect(api.requestsTo(CREDITS)).toHaveLength(0);
  });

  it('al editar solo se captura el nombre, y se guarda en el dispositivo sin tocar el contacto', async () => {
    const db = deviceWithRosa(false);
    const { api } = await renderCustomers(form('customer-1'), db, EVERYTHING);

    const name = await screen.findByLabelText(NAME_FIELD);
    expect(name).toHaveDisplayValue(NAME);
    for (const label of ['Teléfono', 'Correo', 'Notas', 'Límite de crédito']) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
    expect(screen.queryByRole('switch')).toBeNull();

    await fireEvent.changeText(name, 'Rosa Pérez López');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () =>
      expect(await savedNames(db)).toEqual([
        { id: 'customer-1', name: 'Rosa Pérez López', status: 1 },
      ]),
    );
    // Ni una petición: lo guardado sube después, por la cola, y solo con el nombre.
    expect(api.requestsTo(PATCH)).toHaveLength(0);
    expect(api.requestsTo(ROW)).toHaveLength(0);
  });

  it('un cliente nuevo se captura con su nombre y queda en el dispositivo', async () => {
    const db = deviceWithRosa(false);
    const { api } = await renderCustomers(form(), db, EVERYTHING);

    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), OTHER_NAME);
    expect(screen.queryByLabelText('Teléfono')).toBeNull();
    expect(screen.queryByLabelText('Correo')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () =>
      expect((await savedNames(db)).map(({ name, status }) => ({ name, status }))).toEqual([
        { name: OTHER_NAME, status: 1 },
        { name: NAME, status: 1 },
      ]),
    );
    expect(api.requestsTo('POST /customers/')).toHaveLength(0);
  });

  it('inactivar se guarda en el dispositivo', async () => {
    const db = deviceWithRosa(false);
    const { api } = await renderCustomers(list(), db, EVERYTHING);

    await fireEvent.press(await screen.findByRole('button', { name: `Inactivar ${NAME}` }));
    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar' }));

    await waitFor(async () => expect((await savedNames(db))[0]).toMatchObject({ status: 2 }));
    expect(api.requestsTo('DELETE /customers/customer-1/')).toHaveLength(0);
  });
});

describe('lo que el dispositivo guarda de un cliente', () => {
  function entry(opData: Record<string, unknown>): CrudEntry {
    return {
      table: 'ope_cliente',
      id: 'customer-1',
      op: UpdateType.PATCH,
      opData,
      clientId: 1,
      metadata: JSON.stringify({ version: 1 }),
    } as CrudEntry;
  }

  it('su tabla no tiene columnas para el teléfono ni el correo', async () => {
    const db = deviceWithRosa(false);
    const columns = await db.getAll<{ name: string }>('PRAGMA table_info("ope_cliente")');

    expect(columns.map(({ name }) => name).sort()).toEqual(DEVICE_COLUMNS);
    expect(customersResource().resource.local).toMatchObject({
      partial: true,
      fields: { name: { column: 'nombre', type: 'text' } },
    });
    expect(Object.keys(customersResource().resource.local?.fields ?? {})).toEqual(['name']);
  });

  it('un cambio en la cola sube solo el nombre, con la versión que se conocía', async () => {
    const db = deviceWithRosa(false);
    const operations = await buildOperations(
      // Aunque la cola trajera un contacto, la app no sabría de dónde subirlo.
      [entry({ nombre: 'Rosa Pérez López', telefono: PHONE, correo: EMAIL })],
      LOCAL_TABLES,
      'cliente-1',
      db.read,
    );

    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({ table: 'ope_cliente', action: 'update' });
    expect(operations[0]?.payload).toEqual({ name: 'Rosa Pérez López', version: 1 });
  });

  it('si es VIP y su descuento bajan para la venta, pero Clientes no los muestra, no los cambia ni los sube', async () => {
    const db = deviceWithRosa(false);
    const { local } = customersResource().resource;

    expect(local?.readOnly).toEqual({
      is_vip: { column: 'es_vip', type: 'boolean' },
      discount_rate: { column: 'porcentaje_descuento', type: 'text' },
    });
    // Lo que se ve y se cambia sin conexión sale de `fields`: sigue siendo solo el nombre.
    expect(Object.keys(local?.fields ?? {})).toEqual(['name']);
    const operations = await buildOperations(
      [entry({ nombre: 'Rosa Pérez López', es_vip: 1, porcentaje_descuento: '50.00' })],
      LOCAL_TABLES,
      'cliente-1',
      db.read,
    );
    expect(operations[0]?.payload).toEqual({ name: 'Rosa Pérez López', version: 1 });
  });
});

describe('clientes con conexión', () => {
  it('la lista sale de la API, con el teléfono y el correo', async () => {
    const { api } = await renderCustomers(list(), deviceWithRosa(true), EVERYTHING, {
      [LIST]: () => page([ROSA]),
    });

    expect(await screen.findByText(PHONE)).toBeOnTheScreen();
    expect(screen.getByText(EMAIL)).toBeOnTheScreen();
    expect(screen.getByText('Teléfono')).toBeOnTheScreen();
    expect(screen.queryByTestId('resource-device-only')).toBeNull();
    expect(api.requestsTo(LIST)).toHaveLength(1);
  });

  it('al editar, el contacto llega cargado y guardar otro dato no lo borra', async () => {
    const { api } = await renderCustomers(form('customer-1'), deviceWithRosa(true), EVERYTHING, {
      [ROW]: () => ({ body: ROSA }),
      [PATCH]: ({ body }) => ({ body: { ...ROSA, ...(body as object), version: 2 } }),
    });

    expect(await screen.findByLabelText('Teléfono')).toHaveDisplayValue(PHONE);
    expect(screen.getByLabelText('Correo')).toHaveDisplayValue(EMAIL);
    await fireEvent.changeText(screen.getByLabelText(NAME_FIELD), 'Rosa Pérez López');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo(PATCH)).toHaveLength(1));
    expect(api.requestsTo(PATCH)[0]?.body).toMatchObject({
      name: 'Rosa Pérez López',
      phone: PHONE,
      email: EMAIL,
      version: 1,
    });
  });
});

describe('el contacto no se queda a la vista', () => {
  /** Anota cada dibujo en que hay un contacto en pantalla y no debería. */
  function watchLeaks(shouldBeHidden: () => boolean) {
    const leaks: string[] = [];
    const check = () => {
      if (!shouldBeHidden()) {
        return;
      }
      const visible =
        screen.queryAllByText(PHONE).length +
        screen.queryAllByText(EMAIL).length +
        screen.queryAllByDisplayValue(PHONE).length;
      if (visible > 0) {
        leaks.push('contacto a la vista');
      }
    };
    return { leaks, check };
  }

  it('al perder la conexión con la lista abierta, queda solo el nombre', async () => {
    const db = deviceWithRosa(true);
    const { leaks, check } = watchLeaks(() => !db.currentStatus.connected);
    await renderCustomers(list(), db, EVERYTHING, { [LIST]: () => page([ROSA]) }, check);
    expect(await screen.findByText(PHONE)).toBeOnTheScreen();

    await act(async () => db.emitStatus({ connected: false }));

    // Desde el mismo dibujo en que se supo: ni mientras llega la lectura del dispositivo.
    expectNoContacts();
    expect(screen.queryByText('Teléfono')).toBeNull();
    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    expect(screen.getByTestId('resource-device-only')).toBeOnTheScreen();
    expectNoContacts();
    expect(leaks).toEqual([]);
  });

  it('una respuesta de la API que llega ya sin conexión no se muestra ni se conserva', async () => {
    const db = deviceWithRosa(true);
    const { leaks, check } = watchLeaks(() => !db.currentStatus.connected);
    let deliver = () => undefined as void;
    const held = new Promise<void>((resolve) => {
      deliver = resolve;
    });
    const { api } = await renderCustomers(
      list(),
      db,
      EVERYTHING,
      {
        [LIST]: async () => {
          await held;
          return page([ROSA]);
        },
      },
      check,
    );
    await waitFor(() => expect(api.requestsTo(LIST)).toHaveLength(1));

    await act(async () => db.emitStatus({ connected: false }));
    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    await act(async () => deliver());
    await settle();

    expectNoContacts();
    expect(leaks).toEqual([]);
    // Lo que entregó la API no quedó guardado para la próxima vez que haya conexión.
    const kept = client?.getQueryCache().findAll({ queryKey: ['resource', '/customers/'] }) ?? [];
    expect(kept.map((query) => query.queryKey.at(-1))).toEqual(['device']);
  });

  it('al perder la conexión con el formulario abierto, el contacto desaparece y guardar no lo envía', async () => {
    const db = deviceWithRosa(true);
    const { leaks, check } = watchLeaks(() => !db.currentStatus.connected);
    const { api } = await renderCustomers(
      form('customer-1'),
      db,
      EVERYTHING,
      { [ROW]: () => ({ body: ROSA }) },
      check,
    );
    expect(await screen.findByLabelText('Teléfono')).toHaveDisplayValue(PHONE);

    await act(async () => db.emitStatus({ connected: false }));

    expectNoContacts();
    expect(screen.queryByLabelText('Teléfono')).toBeNull();
    const name = await screen.findByLabelText(NAME_FIELD);
    expect(screen.queryByLabelText('Correo')).toBeNull();
    await fireEvent.changeText(name, 'Rosa Pérez López');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () =>
      expect(await savedNames(db)).toEqual([
        { id: 'customer-1', name: 'Rosa Pérez López', status: 1 },
      ]),
    );
    expect(api.requestsTo(PATCH)).toHaveLength(0);
    expect(leaks).toEqual([]);
  });

  it('si la conexión vuelve con el formulario abierto, el contacto llega de la API antes de poder guardarlo', async () => {
    const db = deviceWithRosa(false);
    const { api } = await renderCustomers(form('customer-1'), db, EVERYTHING, {
      [ROW]: () => ({ body: ROSA }),
      [PATCH]: ({ body }) => ({ body: { ...ROSA, ...(body as object), version: 2 } }),
    });
    await screen.findByLabelText(NAME_FIELD);
    expect(screen.queryByLabelText('Teléfono')).toBeNull();

    await act(async () => db.emitStatus({ connected: true }));

    // El campo aparece ya con el teléfono que tiene la API, nunca vacío.
    expect(await screen.findByLabelText('Teléfono')).toHaveDisplayValue(PHONE);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.requestsTo(PATCH)).toHaveLength(1));
    expect(api.requestsTo(PATCH)[0]?.body).toMatchObject({ phone: PHONE, email: EMAIL });
  });

  it('al dejar la pantalla, lo que entregó la API no se queda en el caché', async () => {
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <Button
            label={open ? 'Salir de clientes' : 'Volver a clientes'}
            onPress={() => setOpen(!open)}
          />
          {open ? list() : null}
        </>
      );
    }
    const db = deviceWithRosa(true);
    await renderCustomers(<Host />, db, EVERYTHING, { [LIST]: () => page([ROSA]) });
    expect(await screen.findByText(PHONE)).toBeOnTheScreen();
    expect(cachedCustomers()).toBe(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Salir de clientes' }));

    await waitFor(() => expect(cachedCustomers()).toBe(0));
    // Al volver sin conexión no hay de dónde mostrar el contacto anterior.
    await act(async () => db.emitStatus({ connected: false }));
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a clientes' }));
    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    expectNoContacts();
  });

  it('una respuesta tardía del negocio anterior no se muestra en el negocio nuevo', async () => {
    const first = deviceWithRosa(true, 'negocio-1');
    const second = new TestDatabase(LOCAL_TABLES, 'negocio-2');
    second.emitStatus({ connected: true });
    const byFile: Record<string, TestDatabase> = {
      'prueba_business-1_user-1.db': first,
      'prueba_business-2_user-1.db': second,
    };
    const secondBusiness = createGrant(EVERYTHING, 2);
    secondBusiness.summary.business = { ...secondBusiness.summary.business, id: 'business-2' };
    let deliver = () => undefined as void;
    const held = new Promise<void>((resolve) => {
      deliver = resolve;
    });
    const { store, api } = await createSignedInStore(EVERYTHING, {
      ...TOKEN,
      'POST /auth/switch/': () => ({ body: secondBusiness }),
      // La lista del negocio 1 se queda en camino; la del negocio 2 contesta.
      [LIST]: async ({ headers }) => {
        if (headers.Authorization === 'Bearer access-2') {
          return page([LUIS]);
        }
        await held;
        return page([ROSA]);
      },
    });
    const inSecondBusiness = () => {
      const state = store.getState();
      return state.status === 'signedIn' && state.summary.business.id === 'business-2';
    };
    const leaks: string[] = [];
    const check = () => {
      if (!inSecondBusiness()) {
        return;
      }
      const visible = screen.queryAllByText(PHONE).length + screen.queryAllByText(NAME).length;
      if (visible > 0) {
        leaks.push('cliente del negocio anterior a la vista');
      }
    };
    await renderWithApp(
      <Profiler id="clientes" onRender={check}>
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={(_schema, filename) => byFile[filename].opened()}
          resources={LOCAL_RESOURCES}
        >
          {list()}
        </SyncProvider>
      </Profiler>,
      store,
    );
    await waitFor(() => expect(api.requestsTo(LIST)).toHaveLength(1));

    await act(() => store.switchBusiness('business-2'));
    expect(await screen.findByText(OTHER_NAME)).toBeOnTheScreen();
    await act(async () => deliver());
    await settle();

    expect(screen.queryByText(PHONE)).toBeNull();
    expect(screen.queryByText(NAME)).toBeNull();
    expect(screen.getByText(OTHER_NAME)).toBeOnTheScreen();
    expect(leaks).toEqual([]);
  });
});

describe('lo capturado sin guardar cuando cambia la conexión', () => {
  const TYPED = 'Rosa Pérez López';
  const NEW_PHONE = '5599999999';
  const patched: FakeHandler = ({ body }) => ({ body: { ...ROSA, ...(body as object) } });

  /** Ningún teléfono a la vista: ni el que entregó la API ni el recién escrito. */
  function expectNoPhones(): void {
    expectNoContacts();
    expect(screen.queryByDisplayValue(NEW_PHONE)).toBeNull();
    expect(screen.queryByText(NEW_PHONE)).toBeNull();
  }

  it('al perder la conexión se conserva el nombre escrito, y se guarda solo él', async () => {
    const db = deviceWithRosa(true);
    const { api } = await renderCustomers(form('customer-1'), db, EVERYTHING, {
      [ROW]: () => ({ body: ROSA }),
    });
    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), TYPED);

    await act(async () => db.emitStatus({ connected: false }));

    expect(await screen.findByLabelText(NAME_FIELD)).toHaveDisplayValue(TYPED);
    expectNoContacts();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(async () =>
      expect(await savedNames(db)).toEqual([{ id: 'customer-1', name: TYPED, status: 1 }]),
    );
    // No había cambios en el contacto: no hay nada que confirmar ni que enviar.
    expect(screen.queryByTestId('resource-dropped-edits')).toBeNull();
    expect(api.requestsTo(PATCH)).toHaveLength(0);
  });

  it('al volver la conexión se conserva el nombre escrito y el contacto llega de la API', async () => {
    const db = deviceWithRosa(false);
    const { api } = await renderCustomers(form('customer-1'), db, EVERYTHING, {
      [ROW]: () => ({ body: ROSA }),
      [PATCH]: patched,
    });
    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), TYPED);

    await act(async () => db.emitStatus({ connected: true }));

    expect(await screen.findByLabelText('Teléfono')).toHaveDisplayValue(PHONE);
    expect(screen.getByLabelText(NAME_FIELD)).toHaveDisplayValue(TYPED);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.requestsTo(PATCH)).toHaveLength(1));
    // Guardar solo el nombre no borra el contacto: viaja el que tiene la API.
    expect(api.requestsTo(PATCH)[0]?.body).toMatchObject({
      name: TYPED,
      phone: PHONE,
      email: EMAIL,
      version: 1,
    });
  });

  it('lo que llega de la API no pisa lo que la persona cambió, aunque traiga otra versión', async () => {
    const db = deviceWithRosa(false);
    const newer = { ...ROSA, version: 2, name: 'Rosa en la API', notes: 'Paga los viernes' };
    const { api } = await renderCustomers(form('customer-1'), db, EVERYTHING, {
      [ROW]: () => ({ body: newer }),
      [PATCH]: patched,
    });
    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), TYPED);

    await act(async () => db.emitStatus({ connected: true }));

    // Lo que la persona no tocó sí llega; su nombre se queda.
    expect(await screen.findByLabelText('Notas')).toHaveDisplayValue('Paga los viernes');
    expect(screen.getByLabelText(NAME_FIELD)).toHaveDisplayValue(TYPED);
    expect(screen.queryByDisplayValue('Rosa en la API')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.requestsTo(PATCH)).toHaveLength(1));
    expect(api.requestsTo(PATCH)[0]?.body).toMatchObject({ name: TYPED, phone: PHONE, version: 2 });
  });

  it('un teléfono cambiado no se ve sin conexión, no se descarta sin preguntar y vuelve con la conexión', async () => {
    const db = deviceWithRosa(true);
    const leaks: string[] = [];
    const check = () => {
      if (db.currentStatus.connected) {
        return;
      }
      const visible =
        screen.queryAllByDisplayValue(NEW_PHONE).length +
        screen.queryAllByText(new RegExp(NEW_PHONE)).length +
        screen.queryAllByDisplayValue(PHONE).length;
      if (visible > 0) {
        leaks.push('teléfono a la vista sin conexión');
      }
    };
    const { api } = await renderCustomers(
      form('customer-1'),
      db,
      EVERYTHING,
      { [ROW]: () => ({ body: ROSA }), [PATCH]: patched },
      check,
    );
    await fireEvent.changeText(await screen.findByLabelText('Teléfono'), NEW_PHONE);
    await fireEvent.changeText(screen.getByLabelText(NAME_FIELD), TYPED);

    await act(async () => db.emitStatus({ connected: false }));

    expect(await screen.findByLabelText(NAME_FIELD)).toHaveDisplayValue(TYPED);
    expect(screen.queryByLabelText('Teléfono')).toBeNull();
    expectNoPhones();

    // Guardar ahora dejaría fuera el teléfono: se pregunta antes, nombrando el campo.
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByTestId('resource-dropped-edits')).toBeOnTheScreen();
    expect(screen.getByText(/Teléfono/)).toBeOnTheScreen();
    expectNoPhones();
    await fireEvent.press(screen.getByRole('button', { name: 'Seguir editando' }));
    await settle();
    expect(await savedNames(db)).toEqual([{ id: 'customer-1', name: NAME, status: 1 }]);
    expect(api.requestsTo(PATCH)).toHaveLength(0);

    await act(async () => db.emitStatus({ connected: true }));

    expect(await screen.findByLabelText('Teléfono')).toHaveDisplayValue(NEW_PHONE);
    expect(screen.getByLabelText(NAME_FIELD)).toHaveDisplayValue(TYPED);
    expect(screen.getByLabelText('Correo')).toHaveDisplayValue(EMAIL);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.requestsTo(PATCH)).toHaveLength(1));
    expect(api.requestsTo(PATCH)[0]?.body).toMatchObject({
      name: TYPED,
      phone: NEW_PHONE,
      email: EMAIL,
    });
    expect(leaks).toEqual([]);
  });

  it('si la persona confirma, se guarda solo el nombre y el teléfono escrito no sale del formulario', async () => {
    const db = deviceWithRosa(true);
    const { api } = await renderCustomers(form('customer-1'), db, EVERYTHING, {
      [ROW]: () => ({ body: ROSA }),
    });
    await fireEvent.changeText(await screen.findByLabelText('Teléfono'), NEW_PHONE);
    await fireEvent.changeText(screen.getByLabelText(NAME_FIELD), TYPED);
    await act(async () => db.emitStatus({ connected: false }));
    await screen.findByLabelText(NAME_FIELD);

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByTestId('resource-dropped-edits');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar sin esos cambios' }));

    await waitFor(async () =>
      expect(await savedNames(db)).toEqual([{ id: 'customer-1', name: TYPED, status: 1 }]),
    );
    expect(api.requestsTo(PATCH)).toHaveLength(0);
    // En el dispositivo no quedó ningún teléfono: ni en la tabla ni en otra parte de la fila.
    const [stored] = await db.getAll<Record<string, unknown>>('SELECT * FROM ope_cliente');
    expect(JSON.stringify(stored)).not.toContain(NEW_PHONE);
    expect(JSON.stringify(stored)).not.toContain(PHONE);
  });

  it('en un cliente nuevo, el teléfono escrito tampoco se descarta sin preguntar', async () => {
    const db = deviceWithRosa(true);
    const { api } = await renderCustomers(form(), db, EVERYTHING);
    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), OTHER_NAME);
    await fireEvent.changeText(screen.getByLabelText('Teléfono'), NEW_PHONE);

    await act(async () => db.emitStatus({ connected: false }));

    expect(screen.getByLabelText(NAME_FIELD)).toHaveDisplayValue(OTHER_NAME);
    expectNoPhones();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByTestId('resource-dropped-edits')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Seguir editando' }));
    await settle();
    expect(await savedNames(db)).toHaveLength(1);
    expect(api.requestsTo('POST /customers/')).toHaveLength(0);

    await act(async () => db.emitStatus({ connected: true }));
    expect(await screen.findByLabelText('Teléfono')).toHaveDisplayValue(NEW_PHONE);
  });

  // Con la base del dispositivo, la pantalla se vuelve a montar al cambiar de
  // negocio. Sin ella sigue montada, y lo escrito tampoco debe pasar.
  it.each([
    ['con la base del dispositivo', true],
    ['con la pantalla todavía montada', false],
  ])('lo escrito no pasa al negocio siguiente, %s', async (_case, withDevice) => {
    const first = deviceWithRosa(true, 'negocio-1');
    const second = new TestDatabase(LOCAL_TABLES, 'negocio-2');
    second.emitStatus({ connected: true });
    const byFile: Record<string, TestDatabase> = {
      'prueba_business-1_user-1.db': first,
      'prueba_business-2_user-1.db': second,
    };
    const secondBusiness = createGrant(EVERYTHING, 2);
    secondBusiness.summary.business = { ...secondBusiness.summary.business, id: 'business-2' };
    const OTHER_BUSINESS_CUSTOMER = { ...LUIS, id: 'customer-1', email: null };
    const { store } = await createSignedInStore(EVERYTHING, {
      ...TOKEN,
      'POST /auth/switch/': () => ({ body: secondBusiness }),
      // El mismo identificador en los dos negocios: lo peor que podría pasar.
      [ROW]: ({ headers }) => ({
        body: headers.Authorization === 'Bearer access-2' ? OTHER_BUSINESS_CUSTOMER : ROSA,
      }),
    });
    await renderWithApp(
      withDevice ? (
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={(_schema, filename) => byFile[filename].opened()}
          resources={LOCAL_RESOURCES}
        >
          {form('customer-1')}
        </SyncProvider>
      ) : (
        form('customer-1')
      ),
      store,
    );
    await fireEvent.changeText(await screen.findByLabelText(NAME_FIELD), TYPED);
    await fireEvent.changeText(screen.getByLabelText('Teléfono'), NEW_PHONE);

    await act(() => store.switchBusiness('business-2'));

    expect(await screen.findByDisplayValue(OTHER_NAME)).toBeOnTheScreen();
    expect(screen.queryByDisplayValue(TYPED)).toBeNull();
    expectNoPhones();
  });
});

describe('permisos de clientes', () => {
  beforeEach(() => {
    mockParams = { module: 'customers', resource: 'customers' };
  });

  it.each([
    ['con conexión', true],
    ['sin conexión', false],
  ])('sin permiso de ver, %s no se pide ni se muestra nada', async (_case, connected) => {
    const { api } = await renderCustomers(<ResourceListRoute />, deviceWithRosa(connected), [], {
      [LIST]: () => page([ROSA]),
    });

    expect(await screen.findByText('No disponible')).toBeOnTheScreen();
    await settle();
    expect(screen.queryByText(NAME)).toBeNull();
    expectNoContacts();
    expect(api.requestsTo(LIST)).toHaveLength(0);
  });

  it('con solo el permiso de ver, sin conexión no se ofrece crear, editar ni inactivar', async () => {
    await renderCustomers(<ResourceListRoute />, deviceWithRosa(false), [VIEW]);

    expect(await screen.findByText(NAME)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Nuevo cliente' })).toBeNull();
    expect(screen.queryByRole('button', { name: `Editar ${NAME}` })).toBeNull();
    expect(screen.queryByRole('button', { name: `Inactivar ${NAME}` })).toBeNull();
  });

  it('con sus permisos, sin conexión se ofrece crear, editar e inactivar', async () => {
    await renderCustomers(<ResourceListRoute />, deviceWithRosa(false), EVERYTHING);

    expect(await screen.findByRole('button', { name: `Editar ${NAME}` })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Nuevo cliente' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `Inactivar ${NAME}` })).toBeOnTheScreen();
  });
});
