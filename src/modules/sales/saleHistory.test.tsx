/**
 * El historial de ventas, con las pantallas genéricas reales, la base del
 * dispositivo y una API simulada: qué se lista y en qué orden, qué muestra el
 * detalle de una venta registrada, de una por subir y de una rechazada, y cuándo
 * y cómo se cancela.
 */
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { useEffect } from 'react';

import { buildMenu, LOCAL_RESOURCES, ResourceListRoute } from '@/core/navigation';
import { createRow, SyncProvider } from '@/core/sync';
import { keepRejection } from '@/core/sync/keptRejections';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { modules } from '@/modules';
import { SaleProvider } from '@/modules/sales';
import { ResourceDetailScreen, ResourceListScreen, resourceKeys } from '@/resources';
import { ACTION_REFLECT_WAIT } from '@/resources/data';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { LOCAL_SALES } from './saleData';
import type { SaleRecord } from './saleHistory';
import { saleHistory, saleStatus, saleSubtotal } from './saleHistory';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/sales/history',
  useLocalSearchParams: () => mockParams,
  Slot: () => null,
  Redirect: () => null,
}));

const VIEW = 'ventas.venta.ver';
const CANCEL = 'ventas.venta.cancelar';
const SELL = 'ventas.venta.crear';
const SEE_PRODUCTS = 'catalogo.producto.ver';

const BASE_PATH = '/sales/history';
const COMPLETED = 1;
const CANCELLED = 2;

const PENDING_FOLIO = 'Folio pendiente';
const CANCEL_SALE = 'Cancelar venta';
const REASON = 'Motivo (obligatorio)';
const OFFLINE_REASON =
  'Sin conexión no se puede: Cancelar venta. Se podrá cuando vuelva la conexión.';
const CANCEL_T4 = 'POST /sales/sale-t4/cancel/';

const LOCAL_TABLES = LOCAL_RESOURCES.map(([, local]) => local);
const ACTIVE = { id_estatus_fk: 1, version: 1 };

const ROUTES: Record<string, FakeHandler> = {
  'POST /sync/token/': () => ({
    body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
  }),
};

function seedSale(
  db: TestDatabase,
  id: string,
  folio: string,
  occurredAt: string,
  extra: Record<string, string | number | null> = {},
): void {
  db.seed('ope_venta', {
    id,
    folio,
    ocurrida_en: occurredAt,
    id_cliente_fk: null,
    id_estado_venta_fk: COMPLETED,
    subtotal: '25.50',
    total_descuento: '0.00',
    total_impuesto: '0.00',
    total: '25.50',
    total_pagado: '25.50',
    cambio: '0.00',
    ...ACTIVE,
    ...extra,
  });
}

/**
 * Lo que ya bajó al dispositivo: la venta de la tableta con descuento de cliente
 * y dos pagos (T-000004), una de mostrador (W-000001) y una cancelada (W-000002).
 */
function device({ connected = true }: { connected?: boolean } = {}): TestDatabase {
  const db = new TestDatabase(LOCAL_TABLES);
  db.tracksWrites = true;
  db.seed('ope_cliente', { id: 'customer-vip', nombre: 'Prueba', ...ACTIVE });
  db.seed('ope_metodo_pago', { id: 'cash', nombre: 'Efectivo', ...ACTIVE });
  db.seed('ope_metodo_pago', { id: 'transfer', nombre: 'Transferencia', ...ACTIVE });

  seedSale(db, 'sale-w1', 'W-000001', '2026-12-22T15:00:00.000000Z');
  seedSale(db, 'sale-w2', 'W-000002', '2026-12-23T16:00:00.000000Z', {
    id_estado_venta_fk: CANCELLED,
    cancelada_en: '2026-12-23T16:30:00.000000Z',
    motivo_cancelacion: 'Cobro duplicado',
    version: 2,
  });
  seedSale(db, 'sale-t4', 'T-000004', '2026-12-24T17:05:00.000000Z', {
    id_cliente_fk: 'customer-vip',
    subtotal: '57.95',
    total_descuento: '3.05',
    total: '57.95',
    total_pagado: '57.95',
  });
  db.seed('ope_venta_partida', {
    id: 'line-1',
    id_venta_fk: 'sale-t4',
    id_variante_fk: 'cola',
    descripcion: 'PRUEBA 66 COLA',
    cantidad: '2.000',
    precio_unitario: '25.50',
    importe_descuento: '2.55',
    importe_impuesto: '0.00',
    importe: '48.45',
    ...ACTIVE,
  });
  db.seed('ope_venta_partida', {
    id: 'line-2',
    id_venta_fk: 'sale-t4',
    id_variante_fk: 'lector',
    descripcion: 'PRUEBA 64C LECTOR',
    cantidad: '1.000',
    precio_unitario: '10.00',
    importe_descuento: '0.50',
    importe_impuesto: '0.00',
    importe: '9.50',
    ...ACTIVE,
  });
  db.seed('ope_venta_pago', {
    id: 'payment-1',
    id_venta_fk: 'sale-t4',
    id_metodo_pago_fk: 'cash',
    importe: '30.00',
    referencia: null,
    ...ACTIVE,
  });
  db.seed('ope_venta_pago', {
    id: 'payment-2',
    id_venta_fk: 'sale-t4',
    id_metodo_pago_fk: 'transfer',
    importe: '27.95',
    referencia: 'SPEI-881',
    ...ACTIVE,
  });
  db.emitStatus({ connected });
  return db;
}

/** Una venta de $58.00 ya registrada: $20.00 en efectivo y $38.00 fiados al cliente. */
function seedCreditSale(db: TestDatabase): void {
  db.seed('ope_metodo_pago', { id: 'credit', nombre: 'Fiado', ...ACTIVE });
  seedSale(db, 'sale-c1', 'W-000012', '2026-12-25T18:00:00.000000Z', {
    id_cliente_fk: 'customer-vip',
    subtotal: '58.00',
    total: '58.00',
    // Lo que se fue a crédito cuenta como pagado: así lo guarda la API.
    total_pagado: '58.00',
  });
  db.seed('ope_venta_pago', {
    id: 'payment-c1',
    id_venta_fk: 'sale-c1',
    id_metodo_pago_fk: 'cash',
    importe: '20.00',
    referencia: null,
    ...ACTIVE,
  });
  db.seed('ope_venta_pago', {
    id: 'payment-c2',
    id_venta_fk: 'sale-c1',
    id_metodo_pago_fk: 'credit',
    importe: '38.00',
    referencia: null,
    ...ACTIVE,
  });
}

/** Una venta cobrada en este dispositivo que todavía no sube: como la deja el cobro. */
async function chargeHere(db: TestDatabase, id: string, occurredAt: string): Promise<void> {
  await createRow(db.powerSync, LOCAL_SALES, id, {
    customer_id: null,
    occurred_at: occurredAt,
    expected_total: '35.50',
    lines: [{ variant_id: 'cola', quantity: '1.000', unit_price: '35.50', discount: '0.00' }],
    payments: [{ payment_method: 'cash', amount: '35.50', reference: null }],
  });
}

async function reject(db: TestDatabase, id: string): Promise<void> {
  await keepRejection(db.powerSync, LOCAL_SALES, {
    table: LOCAL_SALES.table,
    id,
    code: 'total_distinto',
    message: 'El total ya no es el que se cobró.',
    sent: { action: 'create', payload: { expected_total: '35.50' }, fields: [], data: {} },
  });
}

/** Lo que hace la sincronización cuando la API canceló la venta: baja la fila ya cambiada. */
async function cancelledComesDown(db: TestDatabase, id: string, reason: string): Promise<void> {
  await db.execute(
    'UPDATE ope_venta SET version = version + 1, id_estado_venta_fk = ?, cancelada_en = ?, motivo_cancelacion = ? WHERE id = ?',
    [CANCELLED, '2026-12-24T18:00:00.000000Z', reason, id],
  );
}

let client: QueryClient | null = null;

function CacheProbe() {
  const current = useQueryClient();
  useEffect(() => {
    client = current;
  }, [current]);
  return null;
}

/** Avisa que la base local cambió, como hace la app cuando baja algo. */
async function localChanged(): Promise<void> {
  await act(() => client?.invalidateQueries({ queryKey: resourceKeys.root }));
}

async function renderHistory(
  db: TestDatabase,
  permissions: string[],
  id?: string,
  routes: Record<string, FakeHandler> = {},
) {
  await setWindowWidth(EXPANDED_TEST_WIDTH);
  const { store, api } = await createSignedInStore(permissions, { ...ROUTES, ...routes });
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={() => db.opened()}
      resources={LOCAL_RESOURCES}
    >
      <CacheProbe />
      {id === undefined ? (
        <ResourceListScreen basePath={BASE_PATH} config={saleHistory} />
      ) : (
        <ResourceDetailScreen basePath={BASE_PATH} config={saleHistory} id={id} />
      )}
    </SyncProvider>,
    store,
  );
  return api;
}

const ROW_NAME = /^([WT]-\d{6}|Folio pendiente)$/;

/** Los folios de la lista, en el orden en que se ven. */
function listed(): string[] {
  return screen
    .queryAllByRole('button', { name: ROW_NAME })
    .map((row) => String(row.props.accessibilityLabel));
}

/** El valor que acompaña a una etiqueta entre los datos del detalle. */
function valueOf(label: string): string {
  // Los datos van antes que las secciones: la primera coincidencia es la del dato.
  let pair = screen.getAllByText(label)[0].parent;
  while (pair) {
    // El primer texto del par es la etiqueta; el segundo, su valor.
    const texts = within(pair).queryAllByText(/.+/);
    if (texts.length > 1) {
      return String(texts[1].props.children);
    }
    pair = pair.parent;
  }
  throw new Error(`«${label}» no tiene valor a la vista.`);
}

const button = (name: string) => screen.getByRole('button', { name });
const filterChip = (name: string) => screen.getByRole('checkbox', { name });

const SYNC_STATES = /^(Por subir|Sin registrar)$/;

/** El estado que muestra la fila sin folio; falla si no hay una sola. */
function pendingRowState(): string {
  return String(within(button(PENDING_FOLIO)).getByText(SYNC_STATES).props.children);
}

async function openCancel(reason: string): Promise<void> {
  await fireEvent.press(button(CANCEL_SALE));
  await fireEvent.changeText(await screen.findByLabelText(REASON), reason);
}

/** El primero abre la ventana; el último es el de la ventana. */
async function confirmCancel(): Promise<void> {
  const buttons = screen.getAllByRole('button', { name: CANCEL_SALE });
  await fireEvent.press(buttons[buttons.length - 1]);
}

afterEach(() => {
  jest.restoreAllMocks();
  mockRouter.push.mockClear();
  mockParams = {};
});

describe('estado y subtotal que se muestran', () => {
  const sale = (fields: Partial<SaleRecord>) => fields as SaleRecord;

  it('una venta registrada está completada o cancelada, según el servidor', () => {
    expect(saleStatus(sale({ version: 1, state_id: COMPLETED }))).toBe('completed');
    expect(saleStatus(sale({ version: 2, state_id: CANCELLED }))).toBe('cancelled');
  });

  it('una venta que no ha bajado del servidor está por subir', () => {
    expect(saleStatus(sale({ state_id: null }))).toBe('pending');
    expect(saleStatus({ version: null as unknown as undefined, state_id: null })).toBe('pending');
  });

  it('una venta que la API rechazó está sin registrar, antes que cualquier otra cosa', () => {
    expect(saleStatus(sale({ state_id: null, is_rejected: true }))).toBe('rejected');
  });

  it('cada estado tiene su etiqueta y su color', () => {
    const state = saleHistory.columns.find((column) => column.key === 'state');
    const shown = (fields: Partial<SaleRecord>) => [
      state?.value(sale(fields), { catalogs: undefined }),
      state?.tone?.(sale(fields)),
    ];

    expect(shown({ version: 1, state_id: COMPLETED })).toEqual(['Completada', 'success']);
    expect(shown({ version: 2, state_id: CANCELLED })).toEqual(['Cancelada', 'neutral']);
    expect(shown({ state_id: null })).toEqual(['Por subir', 'warning']);
    expect(shown({ state_id: null, is_rejected: true })).toEqual(['Sin registrar', 'danger']);
  });

  it('el subtotal es el de la API más el descuento: menos el descuento da el total', () => {
    expect(saleSubtotal({ subtotal: '57.95', discount_total: '3.05' })).toBe('61.00');
    expect(saleSubtotal({ subtotal: '25.50', discount_total: '0.00' })).toBe('25.50');
  });

  it('suma en centavos exactos, sin pasar por decimales binarios', () => {
    expect(saleSubtotal({ subtotal: '0.10', discount_total: '0.20' })).toBe('0.30');
    expect(saleSubtotal({ subtotal: '177346881.17', discount_total: '0.10' })).toBe('177346881.27');
  });

  it('sin el desglose del servidor no se inventa un subtotal', () => {
    expect(saleSubtotal({ subtotal: null, discount_total: null })).toBeNull();
    expect(saleSubtotal({ subtotal: '57.95', discount_total: null })).toBeNull();
  });
});

describe('lista de ventas', () => {
  it('muestra las más recientes primero, con folio, cliente, total y estado', async () => {
    await renderHistory(device(), [VIEW]);

    await waitFor(() => expect(listed()).toEqual(['T-000004', 'W-000002', 'W-000001']));
    const first = within(button('T-000004'));
    expect(first.getByText('Prueba')).toBeOnTheScreen();
    expect(first.getByText('$57.95')).toBeOnTheScreen();
    expect(first.getByText('Completada')).toBeOnTheScreen();
    expect(within(button('W-000002')).getByText('Cancelada')).toBeOnTheScreen();
    expect(within(button('W-000001')).getByText('Público en general')).toBeOnTheScreen();
    expect(screen.getByText('3 en total')).toBeOnTheScreen();
  });

  it('se lee del dispositivo: no pide la lista a la API ni ofrece crear, editar o inactivar', async () => {
    const api = await renderHistory(device({ connected: false }), [VIEW, CANCEL, SELL]);

    await waitFor(() => expect(listed()).toHaveLength(3));
    expect(api.requestsTo('GET /sales/')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Nuev/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Editar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Inactivar/ })).toBeNull();
  });

  it('busca por folio', async () => {
    await renderHistory(device(), [VIEW]);
    await waitFor(() => expect(listed()).toHaveLength(3));

    await fireEvent.changeText(screen.getByLabelText('Buscar por folio'), 'W-');
    await waitFor(() => expect(listed()).toEqual(['W-000002', 'W-000001']));

    await fireEvent.changeText(screen.getByLabelText('Buscar por folio'), 't-000004');
    await waitFor(() => expect(listed()).toEqual(['T-000004']));
  });

  it('filtra por cada estado, y tocar la ficha elegida quita el filtro', async () => {
    const db = device();
    await chargeHere(db, 'sale-pending', '2026-12-24T19:00:00.000Z');
    await chargeHere(db, 'sale-rejected', '2026-12-24T20:00:00.000Z');
    await reject(db, 'sale-rejected');
    await renderHistory(db, [VIEW]);
    await waitFor(() => expect(listed()).toHaveLength(5));

    await fireEvent.press(filterChip('Cancelada'));
    await waitFor(() => expect(listed()).toEqual(['W-000002']));

    await fireEvent.press(filterChip('Completada'));
    await waitFor(() => expect(listed()).toEqual(['T-000004', 'W-000001']));

    // Las dos ventas sin folio se llaman igual en la lista: lo que dice cuál quedó es
    // su estado. Se espera a esa fila, no solo al folio, que ya coincidía con el filtro anterior.
    await fireEvent.press(filterChip('Por subir'));
    await waitFor(() => expect(pendingRowState()).toBe('Por subir'));
    expect(listed()).toEqual([PENDING_FOLIO]);
    expect(screen.getAllByText('Por subir')).toHaveLength(2);

    await fireEvent.press(filterChip('Sin registrar'));
    await waitFor(() => expect(pendingRowState()).toBe('Sin registrar'));
    expect(listed()).toEqual([PENDING_FOLIO]);
    expect(screen.getAllByText('Sin registrar')).toHaveLength(2);

    await fireEvent.press(filterChip('Sin registrar'));
    await waitFor(() => expect(listed()).toHaveLength(5));
  });

  it('una venta por subir va con «Folio pendiente» y «Por subir», en su lugar por hora', async () => {
    const db = device();
    // Cobrada entre la cancelada (día 23) y la de la tableta (día 24, 17:05).
    await chargeHere(db, 'sale-pending', '2026-12-24T09:00:00.000Z');
    await renderHistory(db, [VIEW]);

    await waitFor(() =>
      expect(listed()).toEqual(['T-000004', PENDING_FOLIO, 'W-000002', 'W-000001']),
    );
    const pending = within(button(PENDING_FOLIO));
    expect(pending.getByText('Por subir')).toBeOnTheScreen();
    expect(pending.getByText('$35.50')).toBeOnTheScreen();
  });

  it('cuando la venta baja con su folio, la lista lo muestra', async () => {
    const db = device();
    await chargeHere(db, 'sale-pending', '2026-12-24T19:00:00.000Z');
    await renderHistory(db, [VIEW]);
    await waitFor(() => expect(listed()[0]).toBe(PENDING_FOLIO));

    await db.execute(
      'UPDATE ope_venta SET version = 1, folio = ?, id_estado_venta_fk = ? WHERE id = ?',
      ['W-000011', COMPLETED, 'sale-pending'],
    );
    await localChanged();

    await waitFor(() => expect(listed()[0]).toBe('W-000011'));
    expect(within(button('W-000011')).getByText('Completada')).toBeOnTheScreen();
    expect(within(button('W-000011')).queryByText('Por subir')).toBeNull();
    expect(screen.queryByRole('button', { name: PENDING_FOLIO })).toBeNull();
  });

  it('una venta rechazada va como «Sin registrar»', async () => {
    const db = device();
    await chargeHere(db, 'sale-rejected', '2026-12-24T20:00:00.000Z');
    await reject(db, 'sale-rejected');
    await renderHistory(db, [VIEW]);

    await waitFor(() => expect(listed()[0]).toBe(PENDING_FOLIO));
    expect(within(button(PENDING_FOLIO)).getByText('Sin registrar')).toBeOnTheScreen();
  });

  it('tocar una venta abre su detalle', async () => {
    await renderHistory(device(), [VIEW]);

    await fireEvent.press(await screen.findByRole('button', { name: 'T-000004' }));

    expect(mockRouter.push).toHaveBeenCalledWith(`${BASE_PATH}/sale-t4`);
  });
});

describe('detalle de una venta', () => {
  it('muestra el desglose con el subtotal antes del descuento', async () => {
    await renderHistory(device(), [VIEW], 'sale-t4');

    expect(await screen.findByRole('heading', { name: 'T-000004' })).toBeOnTheScreen();
    expect(valueOf('Estado')).toBe('Completada');
    expect(valueOf('Cliente')).toBe('Prueba');
    expect(valueOf('Subtotal')).toBe('$61.00');
    expect(valueOf('Descuento')).toBe('$3.05');
    expect(valueOf('Impuestos')).toBe('$0.00');
    expect(valueOf('Total')).toBe('$57.95');
    expect(valueOf('Pagado')).toBe('$57.95');
    expect(valueOf('Cambio')).toBe('$0.00');
    // Una venta vigente no habla de cancelación ni de lo que falta por subir.
    expect(screen.queryByText('Cancelada el')).toBeNull();
    expect(screen.queryByText('Motivo de la cancelación')).toBeNull();
    expect(screen.queryByText('Desglose')).toBeNull();
  });

  it('muestra sus partidas y sus pagos', async () => {
    await renderHistory(device(), [VIEW], 'sale-t4');

    const lines = within(await screen.findByLabelText('Partidas'));
    expect(lines.getByText('PRUEBA 66 COLA')).toBeOnTheScreen();
    expect(lines.getByText('2')).toBeOnTheScreen();
    expect(lines.getByText('$25.50')).toBeOnTheScreen();
    expect(lines.getByText('$2.55')).toBeOnTheScreen();
    expect(lines.getByText('$48.45')).toBeOnTheScreen();
    expect(lines.getByText('PRUEBA 64C LECTOR')).toBeOnTheScreen();
    expect(lines.getByText('$9.50')).toBeOnTheScreen();

    const payments = within(screen.getByLabelText('Pagos'));
    expect(payments.getByText('Efectivo')).toBeOnTheScreen();
    expect(payments.getByText('$30.00')).toBeOnTheScreen();
    expect(payments.getByText('Transferencia')).toBeOnTheScreen();
    expect(payments.getByText('$27.95')).toBeOnTheScreen();
    expect(payments.getByText('SPEI-881')).toBeOnTheScreen();
  });

  it('una venta con pago a crédito muestra con qué se fió, y lo pagado incluye lo fiado', async () => {
    const db = device();
    seedCreditSale(db);
    await renderHistory(db, [VIEW], 'sale-c1');

    expect(await screen.findByRole('heading', { name: 'W-000012' })).toBeOnTheScreen();
    expect(valueOf('Cliente')).toBe('Prueba');
    expect(valueOf('Total')).toBe('$58.00');
    expect(valueOf('Pagado')).toBe('$58.00');
    const payments = within(screen.getByLabelText('Pagos'));
    expect(payments.getByText('Efectivo')).toBeOnTheScreen();
    expect(payments.getByText('$20.00')).toBeOnTheScreen();
    expect(payments.getByText('Fiado')).toBeOnTheScreen();
    expect(payments.getByText('$38.00')).toBeOnTheScreen();
  });

  it('no muestra vendedor, dispositivo ni sucursal', async () => {
    await renderHistory(device(), [VIEW], 'sale-t4');
    await screen.findByRole('heading', { name: 'T-000004' });

    expect(screen.queryByText(/Vendedor|Dispositivo|Sucursal/)).toBeNull();
  });

  it('una venta cancelada dice cuándo y por qué, y ya no se puede cancelar', async () => {
    await renderHistory(device(), [VIEW, CANCEL], 'sale-w2');

    expect(await screen.findByRole('heading', { name: 'W-000002' })).toBeOnTheScreen();
    expect(valueOf('Estado')).toBe('Cancelada');
    expect(valueOf('Motivo de la cancelación')).toBe('Cobro duplicado');
    expect(valueOf('Cancelada el')).toMatch(/2026/);
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();
  });

  it('una venta por subir muestra lo que el dispositivo tiene y no ofrece cancelarla', async () => {
    const db = device();
    await chargeHere(db, 'sale-pending', '2026-12-24T19:00:00.000Z');
    await renderHistory(db, [VIEW, CANCEL, SELL], 'sale-pending');

    expect(await screen.findByRole('heading', { name: PENDING_FOLIO })).toBeOnTheScreen();
    expect(valueOf('Estado')).toBe('Por subir');
    expect(valueOf('Total')).toBe('$35.50');
    expect(valueOf('Desglose')).toBe('Se verá completo cuando suba la venta.');
    // El desglose lo calcula el servidor: aquí no se inventa.
    expect(screen.queryByText('Subtotal')).toBeNull();
    expect(screen.queryByText('Impuestos')).toBeNull();
    expect(screen.queryByText('Pagado')).toBeNull();
    const lines = within(screen.getByLabelText('Partidas'));
    expect(lines.getByText('1')).toBeOnTheScreen();
    expect(lines.getByText('$35.50')).toBeOnTheScreen();
    expect(lines.getAllByText('Al subir la venta')).toHaveLength(2);
    const payments = within(screen.getByLabelText('Pagos'));
    expect(payments.getByText('Efectivo')).toBeOnTheScreen();
    expect(payments.getByText('$35.50')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ventas por atender' })).toBeNull();
  });

  it('una venta rechazada lo dice y remite a «Ventas por atender»', async () => {
    const db = device();
    await chargeHere(db, 'sale-rejected', '2026-12-24T20:00:00.000Z');
    await reject(db, 'sale-rejected');
    await renderHistory(db, [VIEW, CANCEL, SELL], 'sale-rejected');

    expect(await screen.findByRole('heading', { name: PENDING_FOLIO })).toBeOnTheScreen();
    expect(valueOf('Estado')).toBe('Sin registrar');
    expect(
      screen.getByText(
        'El servidor no registró esta venta. Atiéndela en «Ventas por atender», en Productos.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Desglose')).toBeNull();
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();

    await fireEvent.press(button('Ventas por atender'));
    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products');
  });

  it('quien no vende ve la venta rechazada, pero no el acceso a atenderla', async () => {
    const db = device();
    await chargeHere(db, 'sale-rejected', '2026-12-24T20:00:00.000Z');
    await reject(db, 'sale-rejected');
    await renderHistory(db, [VIEW], 'sale-rejected');

    await screen.findByRole('heading', { name: PENDING_FOLIO });
    expect(valueOf('Estado')).toBe('Sin registrar');
    expect(screen.queryByRole('button', { name: 'Ventas por atender' })).toBeNull();
  });
});

describe('cancelación de una venta', () => {
  it('sin el permiso de cancelar no se ofrece', async () => {
    await renderHistory(device(), [VIEW, SELL], 'sale-t4');

    await screen.findByRole('heading', { name: 'T-000004' });
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();
  });

  it('pide un motivo y no manda nada sin él', async () => {
    const api = await renderHistory(device(), [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: () => ({ body: {} }),
    });
    await screen.findByRole('heading', { name: 'T-000004' });

    await fireEvent.press(button(CANCEL_SALE));
    await screen.findByLabelText(REASON);
    await confirmCancel();

    expect(await screen.findByText('Este campo es obligatorio.')).toBeOnTheScreen();
    expect(api.requestsTo(CANCEL_T4)).toHaveLength(0);
  });

  it('el motivo no pasa de 200 caracteres', async () => {
    const api = await renderHistory(device(), [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: () => ({ body: {} }),
    });
    await screen.findByRole('heading', { name: 'T-000004' });

    await openCancel('x'.repeat(201));
    await confirmCancel();

    expect(await screen.findByText('Máximo 200 caracteres.')).toBeOnTheScreen();
    expect(api.requestsTo(CANCEL_T4)).toHaveLength(0);
  });

  it('manda el motivo a la API y, al bajar la fila, la venta se ve cancelada', async () => {
    const db = device();
    const api = await renderHistory(db, [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: async () => {
        // La API ya canceló; la sincronización baja la fila un momento después.
        setTimeout(() => void cancelledComesDown(db, 'sale-t4', 'Se cobró de más'), 50);
        return { body: { id: 'sale-t4', state_id: CANCELLED } };
      },
    });
    await screen.findByRole('heading', { name: 'T-000004' });

    await openCancel('Se cobró de más');
    await confirmCancel();

    expect(await screen.findByText('Se canceló la venta.')).toBeOnTheScreen();
    expect(api.requestsTo(CANCEL_T4)).toHaveLength(1);
    expect(api.requestsTo(CANCEL_T4)[0]?.body).toEqual({ reason: 'Se cobró de más' });
    await waitFor(() => expect(valueOf('Estado')).toBe('Cancelada'));
    expect(valueOf('Motivo de la cancelación')).toBe('Se cobró de más');
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();
    // Cancelar no pasa por la cola: nada quedó esperando subir.
    expect(db.queued).toHaveLength(0);
  });

  it('mientras la fila no baja, la ventana sigue esperando y no deja repetir', async () => {
    const db = device();
    const api = await renderHistory(db, [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: () => ({ body: {} }),
    });
    await screen.findByRole('heading', { name: 'T-000004' });

    await openCancel('Se cobró de más');
    await confirmCancel();
    await waitFor(() => expect(api.requestsTo(CANCEL_T4)).toHaveLength(1));

    expect(screen.queryByText('Se canceló la venta.')).toBeNull();
    expect(button('Cancelar')).toBeDisabled();
    await confirmCancel();
    expect(api.requestsTo(CANCEL_T4)).toHaveLength(1);

    await act(() => cancelledComesDown(db, 'sale-t4', 'Se cobró de más'));
    expect(await screen.findByText('Se canceló la venta.')).toBeOnTheScreen();
  });

  it('si la fila no baja antes del tope, avisa que se verá al sincronizar', async () => {
    jest.replaceProperty(ACTION_REFLECT_WAIT, 'timeoutMs', 200);
    const db = device();
    await renderHistory(db, [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: () => ({ body: {} }),
    });
    await screen.findByRole('heading', { name: 'T-000004' });

    await openCancel('Se cobró de más');
    await confirmCancel();

    expect(
      await screen.findByText(
        'Se canceló la venta. Se verá aquí cuando el dispositivo sincronice.',
      ),
    ).toBeOnTheScreen();
    // Todavía se ve como estaba: el dispositivo no ha recibido el cambio.
    expect(valueOf('Estado')).toBe('Completada');

    await cancelledComesDown(db, 'sale-t4', 'Se cobró de más');
    await localChanged();
    await waitFor(() => expect(valueOf('Estado')).toBe('Cancelada'));
  });

  it('si la venta ya estaba cancelada, muestra lo que dice la API y no avisa éxito', async () => {
    const api = await renderHistory(device(), [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: () => ({
        status: 409,
        body: { code: 'venta_ya_cancelada', message: 'La venta ya estaba cancelada.' },
      }),
    });
    await screen.findByRole('heading', { name: 'T-000004' });

    await openCancel('Se cobró de más');
    await confirmCancel();

    expect(await screen.findByText('La venta ya estaba cancelada.')).toBeOnTheScreen();
    expect(api.requestsTo(CANCEL_T4)).toHaveLength(1);
    expect(screen.queryByText(/Se canceló la venta/)).toBeNull();
    // La ventana sigue abierta, con lo capturado.
    expect(screen.getByLabelText(REASON)).toBeOnTheScreen();
  });

  it('si el crédito de la venta ya tiene abonos, la API no la cancela y aquí se dice por qué', async () => {
    const CANCEL_C1 = 'POST /sales/sale-c1/cancel/';
    const db = device();
    seedCreditSale(db);
    const api = await renderHistory(db, [VIEW, CANCEL], 'sale-c1', {
      [CANCEL_C1]: () => ({
        status: 409,
        body: {
          code: 'credito_con_abonos',
          message: 'El crédito ya tiene abonos: no se puede cancelar.',
        },
      }),
    });
    await screen.findByRole('heading', { name: 'W-000012' });

    await openCancel('Devolvió la mercancía');
    await confirmCancel();

    expect(
      await screen.findByText('El crédito ya tiene abonos: no se puede cancelar.'),
    ).toBeOnTheScreen();
    expect(api.requestsTo(CANCEL_C1)).toHaveLength(1);
    expect(api.requestsTo(CANCEL_C1)[0]?.body).toEqual({ reason: 'Devolvió la mercancía' });
    // La venta sigue vigente y la ventana abierta, con el motivo capturado.
    expect(screen.queryByText(/Se canceló la venta/)).toBeNull();
    expect(screen.getByLabelText(REASON)).toBeOnTheScreen();
    expect(valueOf('Estado')).toBe('Completada');
  });

  it('sin conexión el detalle se ve y el botón sale deshabilitado con su motivo', async () => {
    const db = device({ connected: false });
    const api = await renderHistory(db, [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: () => ({ body: {} }),
    });

    expect(await screen.findByRole('heading', { name: 'T-000004' })).toBeOnTheScreen();
    expect(valueOf('Total')).toBe('$57.95');
    expect(button(CANCEL_SALE)).toBeDisabled();
    expect(screen.getByText(OFFLINE_REASON)).toBeOnTheScreen();

    await fireEvent.press(button(CANCEL_SALE));
    expect(screen.queryByLabelText(REASON)).toBeNull();
    expect(api.requestsTo(CANCEL_T4)).toHaveLength(0);

    await act(async () => db.emitStatus({ connected: true }));
    await waitFor(() => expect(button(CANCEL_SALE)).toBeEnabled());
    expect(screen.queryByText(OFFLINE_REASON)).toBeNull();
  });

  it('sin conexión y sin permiso no hay botón ni aviso', async () => {
    await renderHistory(device({ connected: false }), [VIEW], 'sale-t4');

    await screen.findByRole('heading', { name: 'T-000004' });
    expect(screen.queryByRole('button', { name: CANCEL_SALE })).toBeNull();
    expect(screen.queryByText(OFFLINE_REASON)).toBeNull();
  });

  it('si la conexión se va con la ventana abierta, no deja mandar la cancelación', async () => {
    const db = device();
    const api = await renderHistory(db, [VIEW, CANCEL], 'sale-t4', {
      [CANCEL_T4]: () => ({ body: {} }),
    });
    await screen.findByRole('heading', { name: 'T-000004' });
    await openCancel('Se cobró de más');

    await act(async () => db.emitStatus({ connected: false }));

    const buttons = screen.getAllByRole('button', { name: CANCEL_SALE });
    expect(buttons[buttons.length - 1]).toBeDisabled();
    expect(screen.getAllByText(OFFLINE_REASON).length).toBeGreaterThan(0);
    await confirmCancel();
    expect(api.requestsTo(CANCEL_T4)).toHaveLength(0);
  });
});

describe('permisos del historial', () => {
  const menuLabels = (permissions: string[]) =>
    buildMenu(modules, (permission) => permissions.includes(permission)).map(
      (entry) => `${entry.label} ${entry.href}`,
    );

  it('aparece en el menú solo con el permiso de ver ventas', () => {
    expect(menuLabels([VIEW])).toContain(`Ventas ${BASE_PATH}`);
    expect(menuLabels([SELL, CANCEL, SEE_PRODUCTS])).not.toContain(`Ventas ${BASE_PATH}`);
  });

  it('la tabla de ventas entra al dispositivo una sola vez, con el recurso del historial', () => {
    // Declarada dos veces, sus rechazos se contarían dobles al avisar lo que falta por subir.
    const declared = LOCAL_RESOURCES.filter(([, local]) => local.table === LOCAL_SALES.table);

    expect(declared).toEqual([['/sales/', LOCAL_SALES]]);
  });

  it('solo pide el permiso de ver: no se captura, no se edita y no se inactiva', () => {
    expect(saleHistory.permissions).toEqual({ view: VIEW });
    expect(saleHistory.fields).toEqual([]);
    expect(saleHistory.actions?.map((action) => [action.key, action.permission])).toEqual([
      ['resend-ticket', 'mensajeria.ticket.enviar'],
      ['cancel', CANCEL],
    ]);
  });

  async function renderRoute(db: TestDatabase, permissions: string[]) {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
    const { store } = await createSignedInStore(permissions, {
      ...ROUTES,
      'GET /catalogs/': () => ({ body: { units: [] } }),
    });
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={() => db.opened()}
        resources={LOCAL_RESOURCES}
      >
        <SaleProvider>
          <ResourceListRoute />
        </SaleProvider>
      </SyncProvider>,
      store,
    );
  }

  it('la dirección del historial no se abre sin el permiso de ver ventas', async () => {
    mockParams = { module: 'sales', resource: 'history' };
    await renderRoute(device(), [SELL, CANCEL, SEE_PRODUCTS]);

    expect(await screen.findByText('No disponible')).toBeOnTheScreen();
    expect(listed()).toEqual([]);
  });

  it('con el permiso, la dirección abre la lista', async () => {
    mockParams = { module: 'sales', resource: 'history' };
    await renderRoute(device(), [VIEW]);

    await waitFor(() => expect(listed()).toHaveLength(3));
  });

  it('desde Productos, quien vende y puede ver ventas llega al historial', async () => {
    mockParams = { module: 'catalog', resource: 'products' };
    await renderRoute(device(), [SELL, SEE_PRODUCTS, VIEW]);

    await fireEvent.press(await screen.findByRole('button', { name: 'Ver ventas' }));

    expect(mockRouter.push).toHaveBeenCalledWith(BASE_PATH);
  });

  it('desde Productos, quien vende sin poder ver ventas no tiene ese acceso', async () => {
    mockParams = { module: 'catalog', resource: 'products' };
    await renderRoute(device(), [SELL, SEE_PRODUCTS]);

    // El carrito ya está a la vista, con su botón: el acceso iría junto a él.
    await screen.findByRole('button', { name: 'Carrito' });
    expect(screen.queryByRole('button', { name: 'Ver ventas' })).toBeNull();
  });
});
