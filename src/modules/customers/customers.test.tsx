/**
 * Clientes, con la configuración real del módulo contra una API simulada: el
 * crédito con su tasa, el VIP con su descuento y el consumo en el negocio.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { Schemas } from '@/core/api';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';
import { ResourceDetailScreen, ResourceFormScreen } from '@/resources';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
  Slot: () => null,
  Redirect: () => null,
}));

const VIEW = 'clientes.cliente.ver';
const CREATE = 'clientes.cliente.crear';
const CONFIGURE_CREDIT = 'clientes.credito.configurar';
const VIEW_SALES = 'ventas.venta.ver';
const SUMMARY = 'GET /sales/customer-summary/';

const CUSTOMER: Schemas['Customer'] = {
  id: 'customer-1',
  version: 1,
  is_active: true,
  created_at: '2026-12-18T10:00:00-06:00',
  updated_at: '2026-12-18T10:00:00-06:00',
  name: 'Rosa Pérez',
  phone: null,
  email: null,
  accepts_whatsapp: false,
  accepted_whatsapp_at: null,
  credit_enabled: true,
  credit_limit: '0.00',
  credit_rate: '8.00',
  is_vip: true,
  discount_rate: '10.00',
  notes: null,
};

const CONSUMPTION: Schemas['CustomerConsumption'] = {
  purchases: 3,
  last_purchase_at: '2026-12-17T12:00:00-06:00',
  cash: '1200.00',
  credit: '800.00',
  total: '2000.00',
  credit_interest: '64.00',
  credit_paid: '300.00',
  balance: '564.00',
};

function customersResource() {
  const found = findResource('customers', 'customers');
  if (!found) {
    throw new Error('El recurso de clientes no está registrado.');
  }
  return found;
}

async function renderForm(permissions: string[]) {
  const { store, api } = await createSignedInStore(permissions, {
    'POST /customers/': ({ body }) => ({
      status: 201,
      body: { ...CUSTOMER, ...(body as object) },
    }),
  });
  const { resource, basePath } = customersResource();
  await renderWithApp(<ResourceFormScreen basePath={basePath} config={resource} />, store);
  await screen.findByRole('heading', { name: 'Nuevo cliente' });
  return api;
}

async function renderDetail(permissions: string[], routes: Record<string, FakeHandler> = {}) {
  const { store, api } = await createSignedInStore(permissions, {
    'GET /customers/customer-1/': () => ({ body: CUSTOMER }),
    ...routes,
  });
  const { resource, basePath } = customersResource();
  await renderWithApp(
    <ResourceDetailScreen basePath={basePath} config={resource} id="customer-1" />,
    store,
  );
  await screen.findByRole('heading', { name: 'Rosa Pérez' });
  return api;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('formulario de cliente', () => {
  it('la tasa y el límite aparecen al activar el crédito, y el descuento al hacerlo VIP', async () => {
    const api = await renderForm([CREATE, CONFIGURE_CREDIT]);

    expect(screen.queryByLabelText('Tasa de sus créditos')).toBeNull();
    expect(screen.queryByLabelText('Descuento VIP')).toBeNull();

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Rosa');
    await fireEvent.press(screen.getByRole('switch', { name: 'Puede comprar a crédito' }));
    await fireEvent.changeText(await screen.findByLabelText('Tasa de sus créditos'), '8');
    await fireEvent.press(screen.getByRole('switch', { name: 'Cliente VIP' }));
    await fireEvent.changeText(await screen.findByLabelText('Descuento VIP'), '10');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('POST /customers/')).toHaveLength(1));
    expect(api.requestsTo('POST /customers/')[0]?.body).toMatchObject({
      credit_enabled: true,
      credit_rate: '8.00',
      is_vip: true,
      discount_rate: '10.00',
    });
  });

  it('sin VIP no se envía descuento', async () => {
    const api = await renderForm([CREATE, CONFIGURE_CREDIT]);

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Rosa');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('POST /customers/')).toHaveLength(1));
    const body = api.requestsTo('POST /customers/')[0]?.body;
    expect(body).toMatchObject({ is_vip: false });
    expect(body).not.toHaveProperty('discount_rate');
    expect(body).not.toHaveProperty('credit_rate');
  });

  it('sin permiso para el crédito no se ofrece la tasa ni el VIP', async () => {
    await renderForm([CREATE]);

    expect(screen.queryByRole('switch', { name: 'Cliente VIP' })).toBeNull();
    expect(screen.queryByLabelText('Tasa de sus créditos')).toBeNull();
  });
});

describe('detalle de cliente', () => {
  it('muestra su consumo de contado y a crédito', async () => {
    const api = await renderDetail([VIEW, VIEW_SALES], {
      [SUMMARY]: () => ({ body: CONSUMPTION }),
    });

    expect(await screen.findByText('Consumo en el negocio')).toBeOnTheScreen();
    expect(await screen.findByText('$2,000.00')).toBeOnTheScreen();
    expect(screen.getByText('$1,200.00')).toBeOnTheScreen();
    expect(screen.getByText('$800.00')).toBeOnTheScreen();
    expect(screen.getByText('$564.00')).toBeOnTheScreen();
    expect(screen.getByText('17/12/2026')).toBeOnTheScreen();
    expect(api.requestsTo(SUMMARY)[0]?.query).toMatchObject({ customer_id: 'customer-1' });
  });

  it('sin permiso para ver ventas no pide ni muestra el consumo', async () => {
    const api = await renderDetail([VIEW]);

    expect(screen.queryByText('Consumo en el negocio')).toBeNull();
    expect(api.requestsTo(SUMMARY)).toHaveLength(0);
  });
});

describe('créditos del cliente', () => {
  const VIEW_CREDITS = 'finanzas.credito.ver';
  const GRANT = 'finanzas.credito.crear';

  it('lista sus créditos y ofrece darle uno nuevo', async () => {
    const api = await renderDetail([VIEW, VIEW_CREDITS, GRANT], {
      'GET /credits/': () => ({
        body: {
          count: 1,
          results: [
            { id: 'credit-1', folio: 'C-000001', concept: 'Útiles', total: '550.00', balance: 300 },
          ],
        },
      }),
    });

    expect(await screen.findByText('Sus créditos')).toBeOnTheScreen();
    expect(await screen.findByText('C-000001')).toBeOnTheScreen();
    expect(screen.getByText('$300.00')).toBeOnTheScreen();
    expect(api.requestsTo('GET /credits/')[0]?.query).toMatchObject({ customer_id: 'customer-1' });

    await fireEvent.press(screen.getByRole('button', { name: 'Dar crédito' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/finance/credits/new?customer_id=customer-1');
  });

  it('sin permiso de créditos no los pide ni ofrece darlos', async () => {
    const api = await renderDetail([VIEW]);

    expect(screen.queryByText('Sus créditos')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dar crédito' })).toBeNull();
    expect(api.requestsTo('GET /credits/')).toHaveLength(0);
  });
});
