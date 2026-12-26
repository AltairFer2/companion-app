/** La edición en línea de unos cuantos campos de un registro, con la configuración de su recurso. */
import { useQuery } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { useApi } from '@/core/auth';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';

import { resourceKeys } from './data';
import { ResourceInlineEdit } from './ResourceInlineEdit';
import { defineResource } from './types';
import type { ResourceRow } from './types';

interface Customer extends ResourceRow {
  name: string;
  phone: string | null;
  credit_enabled: boolean;
  credit_limit: string;
  credit_rate: string;
}

const EDIT = 'clientes.cliente.editar';
const CONFIGURE = 'clientes.credito.configurar';
const CREDIT_FIELDS = ['credit_enabled', 'credit_limit', 'credit_rate'];
const GET = 'GET /customers/ana/';
const PATCH = 'PATCH /customers/ana/';
const ENABLED = 'Puede comprar a crédito';
const LIMIT = 'Límite de crédito';
const RATE = 'Tasa';
const SAVE = 'Guardar';
const CANCEL = 'Cancelar';

const customers = defineResource<Customer>({
  key: 'customers',
  path: '/customers/',
  icon: 'account-group-outline',
  title: 'Clientes',
  singular: 'cliente',
  permissions: { view: 'clientes.cliente.ver', update: EDIT },
  describe: (customer) => customer.name,
  columns: [],
  fields: [
    { name: 'name', label: 'Nombre', type: 'text', required: true },
    { name: 'phone', label: 'Teléfono', type: 'phone' },
    { name: 'credit_enabled', label: ENABLED, type: 'switch', permission: CONFIGURE },
    {
      name: 'credit_limit',
      label: LIMIT,
      type: 'decimal',
      min: 0,
      prefix: '$',
      permission: CONFIGURE,
      visibleWhen: { field: 'credit_enabled', equals: true },
    },
    {
      name: 'credit_rate',
      label: RATE,
      type: 'decimal',
      min: 0,
      max: 30,
      suffix: '%',
      visibleWhen: { field: 'credit_enabled', equals: true },
    },
  ],
});

const ANA: Customer = {
  id: 'ana',
  version: 3,
  name: 'Ana López',
  phone: '5550001111',
  credit_enabled: false,
  credit_limit: '0.00',
  credit_rate: '0.00',
};

interface Options {
  permissions?: string[];
  routes?: Record<string, FakeHandler>;
  fields?: string[];
  /** Otra pieza de la misma pantalla, montada junto a la edición. */
  beside?: ReactElement;
}

async function renderEdit({
  permissions = [EDIT, CONFIGURE],
  routes = {},
  fields = CREDIT_FIELDS,
  beside,
}: Options = {}) {
  const onSaved = jest.fn();
  const onCancel = jest.fn();
  const { store, api } = await createSignedInStore(permissions, {
    [GET]: () => ({ body: ANA }),
    [PATCH]: ({ body }) => ({ body: { ...ANA, ...(body as object), version: 4 } }),
    ...routes,
  });
  await renderWithApp(
    <>
      {beside}
      <ResourceInlineEdit
        config={customers}
        fields={fields}
        id="ana"
        onCancel={onCancel}
        onSaved={onSaved}
      />
    </>,
    store,
  );
  return { api, onSaved, onCancel };
}

const button = (name: string) => screen.getByRole('button', { name });

describe('editar en línea unos campos de un registro', () => {
  it('lee el registro de la API y muestra solo los campos pedidos, con sus reglas', async () => {
    const { api } = await renderEdit();

    expect(await screen.findByRole('switch', { name: ENABLED })).not.toBeChecked();
    expect(api.requestsTo(GET)).toHaveLength(1);
    // Lo que depende de otro campo se ve cuando ese campo lo pide, como en el formulario.
    expect(screen.queryByLabelText(LIMIT)).toBeNull();
    expect(screen.queryByLabelText('Nombre (obligatorio)')).toBeNull();
    expect(screen.queryByLabelText('Teléfono')).toBeNull();

    await fireEvent(screen.getByRole('switch', { name: ENABLED }), 'valueChange', true);

    expect(await screen.findByLabelText(LIMIT)).toHaveDisplayValue('0');
    expect(screen.getByLabelText(RATE)).toBeOnTheScreen();
  });

  it('guarda con PATCH solo esos campos y la versión que leyó, y entrega lo guardado', async () => {
    const { api, onSaved } = await renderEdit();
    await fireEvent(await screen.findByRole('switch', { name: ENABLED }), 'valueChange', true);
    await fireEvent.changeText(await screen.findByLabelText(LIMIT), '1500');
    await fireEvent.changeText(screen.getByLabelText(RATE), '10');

    await fireEvent.press(button(SAVE));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const [request, ...others] = api.requestsTo(PATCH);
    expect(others).toEqual([]);
    expect(request?.body).toEqual({
      credit_enabled: true,
      credit_limit: '1500.00',
      credit_rate: '10.00',
      version: 3,
    });
    expect(onSaved.mock.calls[0]?.[0]).toMatchObject({
      id: 'ana',
      credit_enabled: true,
      version: 4,
    });
  });

  it('un campo oculto por otro no viaja', async () => {
    const { api, onSaved } = await renderEdit();
    await screen.findByRole('switch', { name: ENABLED });

    await fireEvent.press(button(SAVE));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.requestsTo(PATCH)[0]?.body).toEqual({ credit_enabled: false, version: 3 });
  });

  it('sin el permiso de un campo, ese campo no se ve ni se envía', async () => {
    const { api, onSaved } = await renderEdit({
      permissions: [EDIT],
      fields: ['phone', 'credit_enabled'],
    });

    // El teléfono no pide permiso propio; activar el crédito sí.
    await fireEvent.changeText(await screen.findByLabelText('Teléfono'), '5559998888');
    expect(screen.queryByRole('switch', { name: ENABLED })).toBeNull();
    await fireEvent.press(button(SAVE));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.requestsTo(PATCH)[0]?.body).toEqual({ phone: '5559998888', version: 3 });
  });

  it('sin permiso para editar el recurso no pide nada a la API y lo dice', async () => {
    const { api, onCancel } = await renderEdit({ permissions: [CONFIGURE] });

    expect(
      await screen.findByText('No tienes permiso para cambiar estos datos.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: SAVE })).toBeNull();
    expect(api.requestsTo(GET)).toHaveLength(0);

    await fireEvent.press(button('Cerrar'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('sin permiso para ninguno de los campos pedidos tampoco ofrece guardar', async () => {
    const { api } = await renderEdit({ permissions: [EDIT], fields: ['credit_enabled'] });

    expect(
      await screen.findByText('No tienes permiso para cambiar estos datos.'),
    ).toBeOnTheScreen();
    expect(api.requestsTo(GET)).toHaveLength(0);
  });

  it('si la API rechaza un dato, lo dice en su campo y deja corregir', async () => {
    const { onSaved } = await renderEdit({
      routes: {
        [PATCH]: () => ({
          status: 400,
          body: {
            code: 'datos_invalidos',
            message: 'Revisa los datos enviados.',
            fields: { credit_rate: ['La tasa va de 2 a 30.'] },
          },
        }),
      },
    });
    await fireEvent(await screen.findByRole('switch', { name: ENABLED }), 'valueChange', true);
    await fireEvent.changeText(await screen.findByLabelText(RATE), '1');

    await fireEvent.press(button(SAVE));

    expect(await screen.findByText('La tasa va de 2 a 30.')).toBeOnTheScreen();
    expect(screen.getByText('Revisa los datos enviados.')).toBeOnTheScreen();
    expect(onSaved).not.toHaveBeenCalled();
    expect(button(SAVE)).toBeEnabled();
  });

  it('las reglas del campo se revisan antes de enviar', async () => {
    const { api } = await renderEdit();
    await fireEvent(await screen.findByRole('switch', { name: ENABLED }), 'valueChange', true);
    await fireEvent.changeText(await screen.findByLabelText(RATE), '45');

    await fireEvent.press(button(SAVE));

    expect(await screen.findByText('El máximo es 30.')).toBeOnTheScreen();
    expect(api.requestsTo(PATCH)).toHaveLength(0);
  });

  it('si el registro no se puede leer lo dice, deja reintentar y deja salir', async () => {
    let fails = true;
    const { api, onCancel } = await renderEdit({
      routes: {
        [GET]: () =>
          fails
            ? { status: 404, body: { code: 'no_encontrado', message: 'El cliente no existe.' } }
            : { body: ANA },
      },
    });

    expect(await screen.findByText('El cliente no existe.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: SAVE })).toBeNull();
    fails = false;
    await fireEvent.press(button('Reintentar'));

    expect(await screen.findByRole('switch', { name: ENABLED })).toBeOnTheScreen();
    expect(api.requestsTo(GET).length).toBeGreaterThanOrEqual(2);
    await fireEvent.press(button(CANCEL));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('al guardar, lo que la pantalla ya había pedido de ese recurso se vuelve a pedir', async () => {
    const LIST = 'GET /customers/';
    function Listed() {
      const api = useApi();
      useQuery({
        queryKey: [...resourceKeys.all('/customers/'), 'prueba'],
        queryFn: () => api.get('/customers/'),
      });
      return null;
    }
    const { api, onSaved } = await renderEdit({
      beside: <Listed />,
      routes: { [LIST]: () => ({ body: { count: 0, next: null, results: [] } }) },
    });
    await screen.findByRole('switch', { name: ENABLED });
    await waitFor(() => expect(api.requestsTo(LIST)).toHaveLength(1));

    await fireEvent.press(button(SAVE));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    await waitFor(() => expect(api.requestsTo(LIST)).toHaveLength(2));
  });

  it('«Cancelar» no guarda nada', async () => {
    const { api, onCancel, onSaved } = await renderEdit();
    await fireEvent(await screen.findByRole('switch', { name: ENABLED }), 'valueChange', true);

    await fireEvent.press(button(CANCEL));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(api.requestsTo(PATCH)).toHaveLength(0);
  });
});
