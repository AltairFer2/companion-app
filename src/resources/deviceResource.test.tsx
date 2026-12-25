/**
 * Lo que las pantallas genéricas hacen con un recurso que vive en el
 * dispositivo y tiene una operación que solo puede hacer la API: la operación
 * pide conexión y lo dice, y su resultado se espera a que baje. También lo que
 * un recurso declara para su lista y su detalle: un filtro cuyas opciones piden
 * cosas distintas y datos que solo se muestran en algunos registros.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { LocalTable } from '@/core/sync';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { ACTION_REFLECT_WAIT } from './data';
import { ResourceDetailScreen } from './ResourceDetailScreen';
import { ResourceListScreen } from './ResourceListScreen';
import type { ResourceConfig, ResourceRow } from './types';
import { defineResource } from './types';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));

const VIEW = 'pedidos.pedido.ver';
const CLOSE = 'pedidos.pedido.cerrar';
const CLOSE_ORDER = 'Cerrar pedido';
const CLOSE_ROUTE = 'POST /orders/order-1/close/';
const OFFLINE_REASON =
  'Sin conexión no se puede: Cerrar pedido. Se podrá cuando vuelva la conexión.';
const OPEN = 1;
const CLOSED = 2;

interface Order extends ResourceRow {
  name: string;
  state_id: number | null;
  closing_note: string | null;
}

const ORDERS: LocalTable = {
  table: 'ope_pedido',
  fields: { name: { column: 'nombre', type: 'text' } },
  readOnly: {
    state_id: { column: 'id_estado_fk', type: 'integer' },
    closing_note: { column: 'nota_cierre', type: 'text' },
  },
};

const orders = defineResource<Order>({
  key: 'orders',
  path: '/orders/',
  local: ORDERS,
  icon: 'receipt-text-outline',
  title: 'Pedidos',
  singular: 'pedido',
  permissions: { view: VIEW },
  fields: [],
  describe: (order) => order.name,
  columns: [{ key: 'name', title: 'Nombre', value: (order) => order.name }],
  filter: {
    param: 'status',
    label: 'Estado',
    options: {
      kind: 'static',
      options: [
        { value: 'open', label: 'Abiertos' },
        { value: 'closed', label: 'Cerrados' },
      ],
    },
    query: (value) => ({ state_id: String(value === 'closed' ? CLOSED : OPEN) }),
  },
  details: [
    { key: 'name', title: 'Nombre', value: (order) => order.name },
    {
      key: 'closing_note',
      title: 'Nota de cierre',
      value: (order) => order.closing_note ?? '',
      visible: (order) => order.state_id === CLOSED,
    },
  ],
  actions: [
    {
      key: 'close',
      label: CLOSE_ORDER,
      icon: 'close-circle-outline',
      permission: CLOSE,
      available: (order) => order.state_id === OPEN,
      doneMessage: 'Se cerró el pedido.',
      fields: [{ name: 'note', label: 'Nota', type: 'text', required: true }],
    },
  ],
});

/** El mismo recurso sin tabla en el dispositivo: todo se pide a la API. */
const apiOrders: ResourceConfig<Order> = { ...orders, local: undefined };

const ROUTES: Record<string, FakeHandler> = {
  'POST /sync/token/': () => ({
    body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
  }),
};

function device(connected: boolean): TestDatabase {
  const db = new TestDatabase([ORDERS]);
  db.seed('ope_pedido', {
    id: 'order-1',
    nombre: 'Pedido uno',
    id_estado_fk: OPEN,
    id_estatus_fk: 1,
    version: 4,
  });
  db.seed('ope_pedido', {
    id: 'order-2',
    nombre: 'Pedido dos',
    id_estado_fk: CLOSED,
    nota_cierre: 'Entregado completo',
    id_estatus_fk: 1,
    version: 2,
  });
  db.emitStatus({ connected });
  return db;
}

async function closedComesDown(db: TestDatabase): Promise<void> {
  await db.execute(
    'UPDATE ope_pedido SET version = version + 1, id_estado_fk = ?, nota_cierre = ? WHERE id = ?',
    [CLOSED, 'Listo', 'order-1'],
  );
}

async function renderOrders(
  db: TestDatabase,
  {
    id,
    routes = {},
    config = orders,
  }: {
    id?: string;
    routes?: Record<string, FakeHandler>;
    config?: ResourceConfig<Order>;
  } = {},
) {
  await setWindowWidth(EXPANDED_TEST_WIDTH);
  const { store, api } = await createSignedInStore([VIEW, CLOSE], { ...ROUTES, ...routes });
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={() => db.opened()}
      resources={config.local ? [[config.path, config.local]] : []}
    >
      {id === undefined ? (
        <ResourceListScreen basePath="/orders" config={config} />
      ) : (
        <ResourceDetailScreen basePath="/orders" config={config} id={id} />
      )}
    </SyncProvider>,
    store,
  );
  return api;
}

const button = (name: string) => screen.getByRole('button', { name });

async function submitClose(): Promise<void> {
  await fireEvent.press(button(CLOSE_ORDER));
  await fireEvent.changeText(await screen.findByLabelText('Nota (obligatorio)'), 'Listo');
  const buttons = screen.getAllByRole('button', { name: CLOSE_ORDER });
  await fireEvent.press(buttons[buttons.length - 1]);
}

afterEach(() => jest.restoreAllMocks());

describe('una operación del detalle en un recurso que vive en el dispositivo', () => {
  it('sin conexión sale deshabilitada y dice por qué; al volver, se puede usar', async () => {
    const db = device(false);
    const api = await renderOrders(db, { id: 'order-1' });

    expect(await screen.findByRole('heading', { name: 'Pedido uno' })).toBeOnTheScreen();
    expect(button(CLOSE_ORDER)).toBeDisabled();
    expect(screen.getByText(OFFLINE_REASON)).toBeOnTheScreen();
    await fireEvent.press(button(CLOSE_ORDER));
    expect(screen.queryByLabelText('Nota (obligatorio)')).toBeNull();

    await act(async () => db.emitStatus({ connected: true }));

    await waitFor(() => expect(button(CLOSE_ORDER)).toBeEnabled());
    expect(screen.queryByText(OFFLINE_REASON)).toBeNull();
    expect(api.requestsTo(CLOSE_ROUTE)).toHaveLength(0);
  });

  it('sin una operación que ofrecer no hay aviso de conexión', async () => {
    await renderOrders(device(false), { id: 'order-2' });

    await screen.findByRole('heading', { name: 'Pedido dos' });
    expect(screen.queryByRole('button', { name: CLOSE_ORDER })).toBeNull();
    expect(screen.queryByText(/Sin conexión no se puede/)).toBeNull();
  });

  it('espera a que baje el registro ya cambiado antes de avisar que terminó', async () => {
    const db = device(true);
    const api = await renderOrders(db, {
      id: 'order-1',
      routes: { [CLOSE_ROUTE]: () => ({ body: {} }) },
    });
    await screen.findByRole('heading', { name: 'Pedido uno' });

    await submitClose();
    await waitFor(() => expect(api.requestsTo(CLOSE_ROUTE)).toHaveLength(1));
    expect(screen.queryByText('Se cerró el pedido.')).toBeNull();

    await act(() => closedComesDown(db));

    expect(await screen.findByText('Se cerró el pedido.')).toBeOnTheScreen();
    expect(await screen.findByText('Nota de cierre')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: CLOSE_ORDER })).toBeNull();
  });

  it('si no baja antes del tope, avisa que se verá al sincronizar', async () => {
    jest.replaceProperty(ACTION_REFLECT_WAIT, 'timeoutMs', 150);
    await renderOrders(device(true), {
      id: 'order-1',
      routes: { [CLOSE_ROUTE]: () => ({ body: {} }) },
    });
    await screen.findByRole('heading', { name: 'Pedido uno' });

    await submitClose();

    expect(
      await screen.findByText('Se cerró el pedido. Se verá aquí cuando el dispositivo sincronice.'),
    ).toBeOnTheScreen();
  });

  it('si la API la rechaza, lo dice y no espera nada', async () => {
    await renderOrders(device(true), {
      id: 'order-1',
      routes: {
        [CLOSE_ROUTE]: () => ({
          status: 409,
          body: { code: 'pedido_ya_cerrado', message: 'El pedido ya estaba cerrado.' },
        }),
      },
    });
    await screen.findByRole('heading', { name: 'Pedido uno' });

    await submitClose();

    expect(await screen.findByText('El pedido ya estaba cerrado.')).toBeOnTheScreen();
    expect(screen.queryByText(/Se cerró el pedido/)).toBeNull();
  });
});

describe('una operación del detalle en un recurso que se pide a la API', () => {
  it('no depende de la sincronización: se ofrece y termina sin esperar a que baje nada', async () => {
    const db = device(false);
    const api = await renderOrders(db, {
      id: 'order-1',
      config: apiOrders,
      routes: {
        'GET /orders/order-1/': () => ({
          body: { id: 'order-1', name: 'Pedido uno', state_id: OPEN, closing_note: null },
        }),
        [CLOSE_ROUTE]: () => ({ body: {} }),
      },
    });

    expect(await screen.findByRole('heading', { name: 'Pedido uno' })).toBeOnTheScreen();
    expect(button(CLOSE_ORDER)).toBeEnabled();
    expect(screen.queryByText(/Sin conexión no se puede/)).toBeNull();

    await submitClose();

    expect(await screen.findByText('Se cerró el pedido.')).toBeOnTheScreen();
    expect(api.requestsTo(CLOSE_ROUTE)).toHaveLength(1);
  });
});

describe('datos del detalle que no aplican a todos los registros', () => {
  it('se muestran solo en el registro al que aplican', async () => {
    await renderOrders(device(true), { id: 'order-2' });

    expect(await screen.findByText('Nota de cierre')).toBeOnTheScreen();
    expect(screen.getByText('Entregado completo')).toBeOnTheScreen();
  });

  it('en los demás ni la etiqueta aparece', async () => {
    await renderOrders(device(true), { id: 'order-1' });

    await screen.findByRole('heading', { name: 'Pedido uno' });
    expect(screen.queryByText('Nota de cierre')).toBeNull();
  });
});

describe('un filtro de lista cuyas opciones piden cosas distintas', () => {
  const listed = () =>
    screen
      .queryAllByRole('button', { name: /^Pedido / })
      .map((row) => row.props.accessibilityLabel);

  it('en el dispositivo aplica lo que pide la opción elegida', async () => {
    await renderOrders(device(true));
    await waitFor(() => expect(listed()).toEqual(['Pedido uno', 'Pedido dos']));

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Cerrados' }));
    await waitFor(() => expect(listed()).toEqual(['Pedido dos']));

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Abiertos' }));
    await waitFor(() => expect(listed()).toEqual(['Pedido uno']));

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Abiertos' }));
    await waitFor(() => expect(listed()).toHaveLength(2));
  });

  it('a la API le manda esos mismos parámetros, no el valor de la opción', async () => {
    const api = await renderOrders(device(true), {
      config: apiOrders,
      routes: {
        'GET /orders/': () => ({
          body: {
            count: 1,
            next: null,
            results: [{ id: 'order-2', name: 'Pedido dos', state_id: CLOSED, closing_note: null }],
          },
        }),
      },
    });
    await waitFor(() => expect(listed()).toEqual(['Pedido dos']));

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Cerrados' }));

    await waitFor(() =>
      expect(api.requestsTo('GET /orders/').at(-1)?.query).toMatchObject({
        state_id: String(CLOSED),
      }),
    );
    expect(api.requestsTo('GET /orders/').at(-1)?.query).not.toHaveProperty('status');
  });
});
