/**
 * El ticket por WhatsApp en el detalle de una venta, con las pantallas genéricas
 * reales, la base del dispositivo y una API simulada: qué se ve de cada envío,
 * quién lo ve, cuándo se puede reenviar y qué sube (y qué no) con una venta.
 */
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';

import { LOCAL_RESOURCES } from '@/core/navigation';
import { buildOperations, createRow, SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { ResourceDetailScreen, resourceKeys } from '@/resources';
import { ACTION_REFLECT_WAIT } from '@/resources/data';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { LOCAL_SALES } from './saleData';
import { saleHistory } from './saleHistory';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: () => '/sales/history',
  useLocalSearchParams: () => ({}),
  Slot: () => null,
  Redirect: () => null,
}));

const VIEW = 'ventas.venta.ver';
const SEE_DELIVERIES = 'mensajeria.envio.ver';
const RESEND = 'mensajeria.ticket.enviar';
const CASHIER = [VIEW, SEE_DELIVERIES, RESEND];
const VIEWER = [VIEW, SEE_DELIVERIES];

const SECTION = 'Ticket por WhatsApp';
const RESEND_LABEL = 'Reenviar ticket';
const SIMULATED = 'Simulado: no se envió';
const DONE = 'Se pidió el reenvío del ticket.';
const POST_DELIVERY = 'POST /ticket-deliveries/';

const PENDING = 1;
const SENT = 2;
const FAILED = 3;
const OMITTED = 4;

const SALE = 'sale-1';
const ACTIVE = { id_estatus_fk: 1, version: 1 };
const TABLES = LOCAL_RESOURCES.map(([, local]) => local);

const STATES = { 1: 'Pendiente', 2: 'Enviado', 3: 'Fallido', 4: 'Omitido' };
const REASONS = {
  1: 'El cliente no tiene teléfono',
  2: 'El cliente no aceptó recibir tickets',
  3: 'La venta está cancelada',
  4: 'Pasaron más de 24 horas desde el cobro',
  5: 'Se alcanzó el límite diario de tickets',
};

type Columns = Record<string, string | number | null>;

function seedDelivery(db: TestDatabase, id: string, extra: Columns = {}): void {
  db.seed('ope_envio_ticket', {
    id,
    id_venta_fk: SALE,
    id_estado_envio_fk: SENT,
    id_motivo_omision_fk: null,
    es_manual: 0,
    es_simulado: 0,
    enviado_en: '2026-12-26T18:00:05.000000Z',
    creado_en: '2026-12-26T18:00:00.000000Z',
    ...ACTIVE,
    ...extra,
  });
}

function device(sale: Columns = {}, { connected = true } = {}): TestDatabase {
  const db = new TestDatabase(TABLES);
  db.tracksWrites = true;
  // El id de un catálogo baja como texto; la columna que apunta a él es un número.
  for (const [id, nombre] of Object.entries(STATES)) {
    db.seed('cat_estado_envio', { id, nombre, id_estatus_fk: 1 });
  }
  for (const [id, nombre] of Object.entries(REASONS)) {
    db.seed('cat_motivo_omision', { id, nombre, id_estatus_fk: 1 });
  }
  db.seed('ope_cliente', { id: 'customer-1', nombre: 'Prueba', ...ACTIVE });
  db.seed('ope_venta', {
    id: SALE,
    folio: 'W-000039',
    ocurrida_en: '2026-12-26T18:00:00.000000Z',
    id_cliente_fk: 'customer-1',
    id_estado_venta_fk: 1,
    subtotal: '25.50',
    total_descuento: '0.00',
    total_impuesto: '0.00',
    total: '25.50',
    total_pagado: '25.50',
    cambio: '0.00',
    ...ACTIVE,
    ...sale,
  });
  db.emitStatus({ connected });
  return db;
}

let client: QueryClient | null = null;

function CacheProbe() {
  const current = useQueryClient();
  useEffect(() => {
    client = current;
  }, [current]);
  return null;
}

async function renderSale(
  db: TestDatabase,
  permissions: string[],
  routes: Record<string, FakeHandler> = {},
) {
  await setWindowWidth(EXPANDED_TEST_WIDTH);
  const { store, api } = await createSignedInStore(permissions, {
    'POST /sync/token/': () => ({
      body: { token: 't', expires_at: '2026-12-26T19:00:00Z', endpoint: 'http://ps.test' },
    }),
    ...routes,
  });
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={() => db.opened()}
      resources={LOCAL_RESOURCES}
    >
      <CacheProbe />
      <ResourceDetailScreen basePath="/sales/history" config={saleHistory} id={SALE} />
    </SyncProvider>,
    store,
  );
  await screen.findByRole('heading', { name: /W-000039|Folio pendiente/ });
  return api;
}

const resendButtons = () => screen.queryAllByRole('button', { name: RESEND_LABEL });

async function openResend(): Promise<void> {
  await fireEvent.press(resendButtons()[0]);
  await screen.findByText(/Se le mandará otra vez el ticket/);
}

/** El primero abre la ventana; el último es el de la ventana. */
async function confirmResend(): Promise<void> {
  await fireEvent.press(resendButtons()[resendButtons().length - 1]);
}

const sentId = (body: unknown) => String((body as { id: string }).id);

afterEach(() => jest.restoreAllMocks());

describe('qué se ve de cada envío', () => {
  it.each([
    ['pendiente', { id_estado_envio_fk: PENDING, enviado_en: null }, 'Pendiente'],
    ['enviado', {}, 'Enviado'],
    ['simulado', { es_simulado: 1 }, SIMULATED],
    ['fallido', { id_estado_envio_fk: FAILED, enviado_en: null }, 'Fallido'],
  ])('un envío %s', async (_name, extra, text) => {
    const db = device();
    seedDelivery(db, 'delivery-1', extra);
    await renderSale(db, VIEWER);

    expect(screen.getByRole('heading', { name: SECTION })).toBeOnTheScreen();
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.getByText('Automático')).toBeOnTheScreen();
  });

  it('uno simulado nunca se lee como enviado', async () => {
    const db = device();
    seedDelivery(db, 'delivery-1', { es_simulado: 1 });
    await renderSale(db, VIEWER);

    expect(screen.queryByText('Enviado')).toBeNull();
  });

  it('la marca de simulado no tapa un envío que no salió', async () => {
    const db = device();
    seedDelivery(db, 'delivery-1', { es_simulado: 1, id_estado_envio_fk: FAILED });
    await renderSale(db, VIEWER);

    expect(screen.getByText('Fallido')).toBeOnTheScreen();
    expect(screen.queryByText(SIMULATED)).toBeNull();
  });

  it.each(Object.entries(REASONS))('uno omitido dice su motivo (%s)', async (id, reason) => {
    const db = device();
    seedDelivery(db, 'delivery-1', {
      id_estado_envio_fk: OMITTED,
      id_motivo_omision_fk: Number(id),
      enviado_en: null,
    });
    await renderSale(db, VIEWER);

    expect(screen.getByText('Omitido')).toBeOnTheScreen();
    expect(screen.getByText(reason)).toBeOnTheScreen();
  });

  it('el más reciente va primero, aunque su id sea menor', async () => {
    const db = device();
    seedDelivery(db, 'b-old');
    seedDelivery(db, 'a-new', { es_manual: 1, creado_en: '2026-12-26T19:00:00.000000Z' });
    await renderSale(db, VIEWER);

    const kinds = screen.getAllByText(/^(Automático|Reenvío)$/);
    expect(kinds.map((node) => node.props.children)).toEqual(['Reenvío', 'Automático']);
  });

  it('se lee del dispositivo: sin conexión se ve igual y no se pide a la API', async () => {
    const db = device({}, { connected: false });
    seedDelivery(db, 'delivery-1', { es_simulado: 1 });
    const api = await renderSale(db, VIEWER);

    expect(screen.getByText(SIMULATED)).toBeOnTheScreen();
    expect(api.requests.filter(({ path }) => path.startsWith('/ticket-'))).toEqual([]);
  });
});

describe('una venta sin envíos dice por qué', () => {
  it('sin cliente no hay a quién enviarlo, ni se ofrece reenviar', async () => {
    await renderSale(device({ id_cliente_fk: null }), CASHIER);

    expect(
      screen.getByText('Venta sin cliente: no hay a quién enviarle el ticket.'),
    ).toBeOnTheScreen();
    expect(resendButtons()).toHaveLength(0);
  });

  it('por subir, el ticket espera a que la venta se registre', async () => {
    await renderSale(device({ version: null, id_estado_venta_fk: null, folio: null }), CASHIER);

    expect(screen.getByText('El ticket se envía cuando la venta se registre.')).toBeOnTheScreen();
    expect(resendButtons()).toHaveLength(0);
  });

  it('registrada y sin envíos, se puede mandar', async () => {
    await renderSale(device(), CASHIER);

    expect(screen.getByText('Sin envíos registrados.')).toBeOnTheScreen();
    expect(resendButtons()).toHaveLength(1);
  });

  it('pedida a la API porque no está en el dispositivo, no afirma que no hubo envíos', async () => {
    const db = new TestDatabase(TABLES);
    db.emitStatus({ connected: true });
    await renderSale(db, CASHIER, {
      [`GET /sales/${SALE}/`]: () => ({
        body: {
          id: SALE,
          version: 1,
          folio: 'W-000039',
          state_id: 1,
          customer_id: 'customer-1',
          occurred_at: '2026-12-26T18:00:00Z',
          subtotal: '25.50',
          discount_total: '0.00',
          tax_total: '0.00',
          total: '25.50',
          paid_total: '25.50',
          change: '0.00',
          lines: [],
          payments: [],
        },
      }),
    });

    expect(screen.getByText('Se verá aquí cuando el dispositivo sincronice.')).toBeOnTheScreen();
    expect(screen.queryByText('Sin envíos registrados.')).toBeNull();
    expect(resendButtons()).toHaveLength(0);
  });
});

describe('permisos por rol', () => {
  function withDelivery(): TestDatabase {
    const db = device();
    seedDelivery(db, 'delivery-1');
    return db;
  }

  it('Cajero, Gerente, Administrador y Propietario ven los envíos y reenvían', async () => {
    await renderSale(withDelivery(), CASHIER);

    expect(screen.getByText(SECTION)).toBeOnTheScreen();
    expect(resendButtons()).toHaveLength(1);
  });

  it('Consulta ve los envíos y no reenvía', async () => {
    await renderSale(withDelivery(), VIEWER);

    expect(screen.getByText(SECTION)).toBeOnTheScreen();
    expect(resendButtons()).toHaveLength(0);
  });

  it('sin el permiso no se ven, aunque hayan bajado al dispositivo', async () => {
    await renderSale(withDelivery(), [VIEW]);

    expect(screen.getByText('Partidas')).toBeOnTheScreen();
    expect(screen.queryByText(SECTION)).toBeNull();
    expect(screen.queryByText('Enviado')).toBeNull();
  });
});

describe('reenvío', () => {
  it('no se ofrece con otro envío en camino ni con la venta cancelada', async () => {
    const pending = device();
    seedDelivery(pending, 'delivery-1');
    seedDelivery(pending, 'delivery-2', { id_estado_envio_fk: PENDING });
    await renderSale(pending, CASHIER);
    expect(resendButtons()).toHaveLength(0);
    await screen.unmount();

    await renderSale(device({ id_estado_venta_fk: 2 }), CASHIER);
    expect(resendButtons()).toHaveLength(0);
  });

  it('pregunta antes, manda la venta y termina cuando el envío baja', async () => {
    const db = device();
    seedDelivery(db, 'delivery-1', { es_simulado: 1 });
    const api = await renderSale(db, CASHIER, {
      [POST_DELIVERY]: ({ body }) => {
        setTimeout(
          () =>
            seedDelivery(db, sentId(body), {
              es_manual: 1,
              es_simulado: 1,
              creado_en: '2026-12-26T20:00:00.000000Z',
            }),
          50,
        );
        return { status: 201, body: {} };
      },
    });

    await openResend();
    expect(api.requestsTo(POST_DELIVERY)).toHaveLength(0);
    await confirmResend();

    expect(await screen.findByText(DONE)).toBeOnTheScreen();
    const [request] = api.requestsTo(POST_DELIVERY);
    const id = sentId(request?.body);
    expect(request?.body).toEqual({ sale_id: SALE, id });
    expect(request?.headers['Idempotency-Key']).toBe(id);
    expect(await screen.findByText('Reenvío')).toBeOnTheScreen();
    expect(screen.getAllByText(SIMULATED)).toHaveLength(2);
    // Reenviar no pasa por la cola: nada quedó esperando subir.
    expect(db.queued).toHaveLength(0);
  });

  it('cancelar la pregunta no manda nada', async () => {
    const api = await renderSale(device(), CASHIER);

    await openResend();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(resendButtons()).toHaveLength(1));
    expect(api.requestsTo(POST_DELIVERY)).toHaveLength(0);
  });

  it('si la respuesta se pierde, reintentar repite la misma operación', async () => {
    const db = device();
    let calls = 0;
    const api = await renderSale(db, CASHIER, {
      [POST_DELIVERY]: ({ body }) => {
        calls += 1;
        if (calls === 1) {
          throw new Error('Se cortó la conexión.');
        }
        seedDelivery(db, sentId(body), { es_manual: 1 });
        return { status: 200, body: {} };
      },
    });

    await openResend();
    await confirmResend();
    await screen.findByText(/No se pudo|conexión/);
    await confirmResend();

    expect(await screen.findByText(DONE)).toBeOnTheScreen();
    const [first, second] = api.requestsTo(POST_DELIVERY);
    expect(second?.body).toEqual(first?.body);
    expect(second?.headers['Idempotency-Key']).toBe(first?.headers['Idempotency-Key']);
  });

  it('cada ventana es otro reenvío, con su propia llave', async () => {
    const db = device();
    const api = await renderSale(db, CASHIER, {
      [POST_DELIVERY]: ({ body }) => {
        seedDelivery(db, sentId(body), { es_manual: 1 });
        return { status: 201, body: {} };
      },
    });

    for (const expected of [1, 2]) {
      await openResend();
      await confirmResend();
      await waitFor(() => expect(screen.getAllByText('Reenvío')).toHaveLength(expected));
      await waitFor(() => expect(resendButtons()).toHaveLength(1));
    }

    const [first, second] = api.requestsTo(POST_DELIVERY);
    expect(sentId(second?.body)).not.toBe(sentId(first?.body));
  });

  it.each([
    [422, 'envio_no_posible', 'El cliente no tiene teléfono.'],
    [422, 'envio_no_posible', 'El cliente no aceptó recibir tickets.'],
    [422, 'envio_no_posible', 'La venta está cancelada.'],
    [422, 'envio_no_posible', 'Se alcanzó el límite diario de tickets.'],
    [409, 'envio_en_curso', 'El ticket de esta venta ya se está enviando.'],
    [403, 'sucursal_no_permitida', 'No tienes acceso a la sucursal de esta venta.'],
  ])('si la API no puede (%s %s), dice por qué: %s', async (status, code, message) => {
    await renderSale(device(), CASHIER, {
      [POST_DELIVERY]: () => ({ status, body: { code, message } }),
    });

    await openResend();
    await confirmResend();

    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it('si el envío tarda en bajar, lo dice y no da por hecho que se ve', async () => {
    jest.replaceProperty(ACTION_REFLECT_WAIT, 'timeoutMs', 200);
    const db = device();
    let id = '';
    await renderSale(db, CASHIER, {
      [POST_DELIVERY]: ({ body }) => {
        id = sentId(body);
        return { status: 201, body: {} };
      },
    });

    await openResend();
    await confirmResend();

    expect(
      await screen.findByText(`${DONE} Se verá aquí cuando el dispositivo sincronice.`),
    ).toBeOnTheScreen();
    seedDelivery(db, id, { es_manual: 1 });
    await act(() => client?.invalidateQueries({ queryKey: resourceKeys.root }));
    expect(await screen.findByText('Reenvío')).toBeOnTheScreen();
  });

  it('sin conexión sale deshabilitado con su motivo', async () => {
    const api = await renderSale(device({}, { connected: false }), CASHIER);

    expect(resendButtons()[0]).toBeDisabled();
    expect(
      screen.getByText(
        'Sin conexión no se puede: Reenviar ticket. Se podrá cuando vuelva la conexión.',
      ),
    ).toBeOnTheScreen();
    expect(api.requestsTo(POST_DELIVERY)).toHaveLength(0);
  });

  it('si la conexión se va con la ventana abierta, no deja mandarlo', async () => {
    const db = device();
    const api = await renderSale(db, CASHIER);
    await openResend();

    await act(async () => db.emitStatus({ connected: false }));
    await confirmResend();

    expect(resendButtons()[resendButtons().length - 1]).toBeDisabled();
    expect(api.requestsTo(POST_DELIVERY)).toHaveLength(0);
  });
});

describe('la cola de subida', () => {
  const SALE_BODY = {
    customer_id: 'customer-1',
    occurred_at: '2026-12-26T18:00:00.000Z',
    expected_total: '25.50',
    lines: [{ variant_id: 'v-1', quantity: '1.000', unit_price: '25.50', discount: '0.00' }],
    payments: [{ payment_method: 'cash', amount: '25.50', reference: null }],
  };

  it('una venta nueva sube con sus partidas y pagos, sin ninguna lista de envíos', async () => {
    const db = device();
    await createRow(db.powerSync, LOCAL_SALES, 'sale-new', SALE_BODY);

    const [operation] = await buildOperations(db.queued[0].crud, TABLES, 'cliente-1', db.read);

    expect(operation?.action).toBe('create');
    expect(Object.keys(operation?.payload ?? {}).sort()).toEqual([
      'customer_id',
      'expected_total',
      'lines',
      'occurred_at',
      'payments',
    ]);
  });

  it('un envío que bajara antes de subir la venta tampoco viaja con ella', async () => {
    const db = device();
    await createRow(db.powerSync, LOCAL_SALES, 'sale-new', SALE_BODY);
    seedDelivery(db, 'delivery-1', { id_venta_fk: 'sale-new' });

    const [operation] = await buildOperations(db.queued[0].crud, TABLES, 'cliente-1', db.read);

    expect(operation?.payload).not.toHaveProperty('deliveries');
  });

  it('un cambio en la tabla de envíos no genera ninguna subida', async () => {
    const db = device();
    seedDelivery(db, 'delivery-1');
    await db.writeTransaction((tx) =>
      tx.execute('UPDATE ope_envio_ticket SET es_manual = 1 WHERE id = ?', ['delivery-1']),
    );

    expect(await buildOperations(db.queued[0].crud, TABLES, 'cliente-1', db.read)).toEqual([]);
  });

  it('el dispositivo no declara el error técnico ni los identificadores del proveedor', () => {
    const child = LOCAL_SALES.children?.deliveries;
    const columns = child?.kind === 'rows' ? Object.values(child.fields) : [];

    expect(columns.map(({ column }) => column).sort()).toEqual([
      'enviado_en',
      'es_manual',
      'es_simulado',
      'id_estado_envio_fk',
      'id_motivo_omision_fk',
    ]);
  });
});
