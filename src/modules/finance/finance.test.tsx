/**
 * Créditos a clientes, con la configuración real del módulo contra una API
 * simulada: el detalle con su calendario, el abono, la cancelación, el ticket
 * y el plazo que cambia de forma según el tipo.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { Schemas } from '@/core/api';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';
import { ResourceDetailScreen, ResourceFormScreen, ResourceListScreen } from '@/resources';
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

const VIEW = 'finanzas.credito.ver';
const CREATE = 'finanzas.credito.crear';
const PAY = 'finanzas.credito.abonar';
const CANCEL = 'finanzas.credito.cancelar';

const CREDIT: Schemas['Credit'] = {
  id: 'credit-1',
  version: 1,
  is_active: true,
  created_at: '2026-12-18T10:00:00-06:00',
  updated_at: '2026-12-18T10:00:00-06:00',
  folio: 'C-000001',
  state_id: 1,
  customer_id: 'customer-1',
  customer_name: 'Rosa Pérez',
  sale_id: null,
  concept: 'Útiles escolares',
  amount: '1000.00',
  rate: '10.00',
  interest: '100.00',
  total: '1100.00',
  term_type_id: 1,
  number_of_payments: 2,
  frequency_id: 2,
  deadline: '2027-01-17',
  granted_at: '2026-12-18T10:00:00-06:00',
  paid_at: null,
  cancelled_at: null,
  cancellation_reason: null,
  paid: 0,
  balance: 1100,
  schedule: [
    { number: 1, due_date: '2027-01-02', amount: '550.00' },
    { number: 2, due_date: '2027-01-17', amount: '550.00' },
  ],
  payments: [],
};

const CATALOGS: FakeHandler = () => ({
  body: {
    credit_states: [
      { id: 1, key: 'vigente', name: 'Vigente' },
      { id: 2, key: 'liquidado', name: 'Liquidado' },
    ],
    credit_term_types: [
      { id: 1, key: 'pagos', name: 'En pagos' },
      { id: 2, key: 'fecha_limite', name: 'Fecha límite' },
    ],
    payment_frequencies: [
      { id: 1, key: 'semanal', name: 'Semanal' },
      { id: 2, key: 'quincenal', name: 'Quincenal' },
    ],
    payment_types: [
      { id: 1, key: 'efectivo', name: 'Efectivo' },
      { id: 2, key: 'tarjeta', name: 'Tarjeta' },
      { id: 5, key: 'credito', name: 'Crédito' },
    ],
  },
});

function creditsResource() {
  const found = findResource('finance', 'credits');
  if (!found) {
    throw new Error('El recurso de créditos no está registrado.');
  }
  return found;
}

async function renderDetail(
  permissions: string[],
  credit: Schemas['Credit'] = CREDIT,
  routes: Record<string, FakeHandler> = {},
) {
  const { store, api } = await createSignedInStore(permissions, {
    'GET /catalogs/': CATALOGS,
    'GET /credits/credit-1/': () => ({ body: credit }),
    ...routes,
  });
  const { resource, basePath } = creditsResource();
  await renderWithApp(
    <ResourceDetailScreen basePath={basePath} config={resource} id="credit-1" />,
    store,
  );
  await screen.findByRole('heading', { name: 'C-000001 · Rosa Pérez' });
  return api;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('detalle de un crédito', () => {
  it('muestra lo que se debe, la tasa, el plazo y el calendario', async () => {
    await renderDetail([VIEW]);

    expect(screen.getByText('10 % = $100.00')).toBeOnTheScreen();
    // El total y el saldo coinciden mientras no haya abonos.
    expect(screen.getAllByText('$1,100.00')).toHaveLength(2);
    expect(await screen.findByText('2 pagos, quincenal')).toBeOnTheScreen();
    expect(screen.getByText('02/01/2027')).toBeOnTheScreen();
    expect(screen.getAllByText('$550.00')).toHaveLength(2);
    expect(screen.getByText('Todavía no hay abonos.')).toBeOnTheScreen();
  });

  it('solo con permiso ofrece abonar y cancelar', async () => {
    await renderDetail([VIEW]);

    expect(screen.queryByRole('button', { name: 'Registrar abono' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancelar crédito' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver ticket' })).toBeOnTheScreen();
  });

  it('registra un abono sin ofrecer «Crédito» como forma de pago', async () => {
    const api = await renderDetail([VIEW, PAY], CREDIT, {
      'POST /credits/credit-1/pay/': () => ({ status: 201, body: {} }),
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Registrar abono' }));
    await fireEvent.changeText(await screen.findByLabelText('Abono (obligatorio)'), '300');
    // Ya viene en «Efectivo»; se abre solo para revisar las opciones.
    await fireEvent.press(screen.getByRole('combobox', { name: 'Forma de pago (obligatorio)' }));
    expect(await screen.findByRole('radio', { name: 'Tarjeta' })).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: 'Crédito' })).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Efectivo' }));
    // El primero abre la ventana; el último es el de la ventana.
    const buttons = screen.getAllByRole('button', { name: 'Registrar abono' });
    await fireEvent.press(buttons[buttons.length - 1]);

    await waitFor(() => expect(api.requestsTo('POST /credits/credit-1/pay/')).toHaveLength(1));
    expect(api.requestsTo('POST /credits/credit-1/pay/')[0]?.body).toEqual({
      amount: '300.00',
      payment_type_id: 1,
      reference: null,
      notes: null,
    });
    expect(await screen.findByText(/Se registró el abono/)).toBeOnTheScreen();
  });

  it('un crédito con abonos ya no se cancela', async () => {
    const withPayment = {
      ...CREDIT,
      paid: 300,
      balance: 800,
      payments: [
        {
          id: 'payment-1',
          sequence: 1,
          payment_type_id: 1,
          amount: '300.00',
          previous_balance: '1100.00',
          new_balance: '800.00',
          reference: null,
          notes: null,
          occurred_at: '2026-12-20T12:00:00-06:00',
        },
      ],
    };
    await renderDetail([VIEW, PAY, CANCEL], withPayment);

    expect(screen.getByRole('button', { name: 'Registrar abono' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancelar crédito' })).toBeNull();
    expect(screen.getAllByText('$800.00').length).toBeGreaterThan(0);
  });

  it('muestra el ticket como lo recibirá el cliente', async () => {
    await renderDetail([VIEW], CREDIT, {
      'GET /credits/credit-1/ticket/': () => ({
        body: {
          business: 'Papelería Luna',
          title: 'Crédito otorgado',
          folio: 'C-000001',
          text: '*Papelería Luna*\nTasa fija: 10 % = $100.00\n*Saldo: $1,100.00*',
        },
      }),
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Ver ticket' }));

    expect(await screen.findByText('Saldo: $1,100.00')).toBeOnTheScreen();
    expect(screen.getByText('Tasa fija: 10 % = $100.00')).toBeOnTheScreen();
  });
});

describe('alta de un crédito', () => {
  async function renderForm(initialValues?: Record<string, string>) {
    const { store, api } = await createSignedInStore([VIEW, CREATE], {
      'GET /catalogs/': CATALOGS,
      'GET /customers/': () => ({
        body: { count: 1, results: [{ id: 'customer-1', name: 'Rosa Pérez' }] },
      }),
      'POST /credits/': ({ body }) => ({ status: 201, body: { ...CREDIT, ...(body as object) } }),
    });
    const { resource, basePath } = creditsResource();
    await renderWithApp(
      <ResourceFormScreen basePath={basePath} config={resource} initialValues={initialValues} />,
      store,
    );
    await screen.findByRole('heading', { name: 'Nuevo crédito' });
    return api;
  }

  it('desde el cliente llega con el cliente ya elegido', async () => {
    const api = await renderForm({ customer_id: 'customer-1' });

    await fireEvent.changeText(screen.getByLabelText('Concepto (obligatorio)'), 'Útiles');
    await fireEvent.changeText(screen.getByLabelText('Importe (obligatorio)'), '500');
    await fireEvent.changeText(screen.getByLabelText('Número de pagos (obligatorio)'), '2');
    await fireEvent.press(screen.getByRole('combobox', { name: 'Cada cuándo paga (obligatorio)' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Semanal' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('POST /credits/')).toHaveLength(1));
    expect(api.requestsTo('POST /credits/')[0]?.body).toMatchObject({
      customer_id: 'customer-1',
      amount: '500.00',
    });
  });

  it('solo ofrece clientes con crédito y pide el plazo según su tipo', async () => {
    const api = await renderForm();
    await waitFor(() => expect(api.requestsTo('GET /customers/')).toHaveLength(1));
    expect(api.requestsTo('GET /customers/')[0]?.query).toMatchObject({ credit_enabled: 'true' });

    expect(screen.getByLabelText('Número de pagos (obligatorio)')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Fecha límite (obligatorio)')).toBeNull();

    await fireEvent.press(screen.getByRole('combobox', { name: 'Plazo (obligatorio)' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Fecha límite' }));

    expect(await screen.findByLabelText('Fecha límite (obligatorio)')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Número de pagos (obligatorio)')).toBeNull();
  });

  it('con fecha límite envía la fecha y no los pagos', async () => {
    const api = await renderForm();

    await fireEvent.press(screen.getByRole('combobox', { name: 'Cliente (obligatorio)' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Rosa Pérez' }));
    await fireEvent.changeText(screen.getByLabelText('Concepto (obligatorio)'), 'Útiles');
    await fireEvent.changeText(screen.getByLabelText('Importe (obligatorio)'), '1000');
    await fireEvent.press(screen.getByRole('combobox', { name: 'Plazo (obligatorio)' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Fecha límite' }));
    await fireEvent.changeText(
      await screen.findByLabelText('Fecha límite (obligatorio)'),
      '31/02/2027',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Escribe una fecha válida, como 31/12/2026.')).toBeOnTheScreen();
    expect(api.requestsTo('POST /credits/')).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText('Fecha límite (obligatorio)'), '28/02/2027');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('POST /credits/')).toHaveLength(1));
    expect(api.requestsTo('POST /credits/')[0]?.body).toEqual({
      customer_id: 'customer-1',
      concept: 'Útiles',
      amount: '1000.00',
      term_type_id: 2,
      deadline: '2027-02-28',
    });
  });

  it('en pagos exige cuántos y cada cuándo', async () => {
    const api = await renderForm();

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByLabelText('Número de pagos (obligatorio)')).toBeOnTheScreen();
    // Cliente, concepto, importe y, por ser en pagos, cuántos y cada cuándo.
    await waitFor(() => expect(screen.getAllByText('Este campo es obligatorio.')).toHaveLength(5));
    expect(api.requestsTo('POST /credits/')).toHaveLength(0);
  });
});

describe('clientes con crédito', () => {
  const OWING: Schemas['CreditAccount'] = {
    id: 'customer-1',
    name: 'Rosa Pérez',
    credit_limit: '2000.00',
    credit_rate: '10.00',
    active_credits: 1,
    balance: '1100.00',
    available: '900.00',
  };
  const NEW_ACCOUNT: Schemas['CreditAccount'] = {
    id: 'customer-2',
    name: 'Luis Gómez',
    credit_limit: '0.00',
    credit_rate: '0.00',
    active_credits: 0,
    balance: '0.00',
    available: null,
  };

  function accountsResource() {
    const found = findResource('finance', 'accounts');
    if (!found) {
      throw new Error('La cartera de crédito no está registrada.');
    }
    return found;
  }

  it('aparece cada cliente con crédito activo, aunque todavía no deba nada', async () => {
    const { store } = await createSignedInStore([VIEW], {
      'GET /credit-accounts/': () => ({ body: { count: 2, results: [OWING, NEW_ACCOUNT] } }),
    });
    const { resource, basePath } = accountsResource();
    await renderWithApp(<ResourceListScreen basePath={basePath} config={resource} />, store);

    expect(await screen.findByText('Luis Gómez')).toBeOnTheScreen();
    expect(screen.getByText('Rosa Pérez')).toBeOnTheScreen();
    expect(screen.getByText('$0.00')).toBeOnTheScreen();
    expect(screen.getAllByText('Sin límite').length).toBeGreaterThan(0);
    // Solo se consulta: los créditos se dan desde el cliente.
    expect(screen.queryByRole('button', { name: /Nuevo/ })).toBeNull();
  });

  it('su detalle muestra sus créditos y lleva a darle uno nuevo', async () => {
    const { store, api } = await createSignedInStore([VIEW, CREATE], {
      'GET /catalogs/': CATALOGS,
      'GET /credit-accounts/customer-1/': () => ({ body: OWING }),
      'GET /credits/': () => ({ body: { count: 1, results: [CREDIT] } }),
    });
    const { resource, basePath } = accountsResource();
    await renderWithApp(
      <ResourceDetailScreen basePath={basePath} config={resource} id="customer-1" />,
      store,
    );
    await screen.findByRole('heading', { name: 'Rosa Pérez' });

    expect(await screen.findByText('C-000001')).toBeOnTheScreen();
    expect(api.requestsTo('GET /credits/')[0]?.query).toMatchObject({ customer_id: 'customer-1' });
    await fireEvent.press(screen.getByText('C-000001'));
    expect(mockRouter.push).toHaveBeenCalledWith('/finance/credits/credit-1');

    await fireEvent.press(screen.getByRole('button', { name: 'Dar crédito' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/finance/credits/new?customer_id=customer-1');
  });

  it('sin permiso para otorgar no ofrece «Dar crédito»', async () => {
    const { store } = await createSignedInStore([VIEW], {
      'GET /catalogs/': CATALOGS,
      'GET /credit-accounts/customer-1/': () => ({ body: OWING }),
      'GET /credits/': () => ({ body: { count: 0, results: [] } }),
    });
    const { resource, basePath } = accountsResource();
    await renderWithApp(
      <ResourceDetailScreen basePath={basePath} config={resource} id="customer-1" />,
      store,
    );
    await screen.findByRole('heading', { name: 'Rosa Pérez' });

    expect(screen.queryByRole('button', { name: 'Dar crédito' })).toBeNull();
  });
});
