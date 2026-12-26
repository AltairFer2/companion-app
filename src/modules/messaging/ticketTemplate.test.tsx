/**
 * La plantilla del ticket, entrando por su dirección como desde el menú, con el
 * formulario genérico real y una API simulada: quién entra, qué se guarda, qué
 * muestra la vista previa y qué pasa sin conexión.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { buildMenu, LOCAL_RESOURCES, ResourceListRoute } from '@/core/navigation';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { modules } from '@/modules';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: () => false,
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/messaging/ticket-template',
  useLocalSearchParams: () => ({ module: 'messaging', resource: 'ticket-template' }),
  Slot: () => null,
  Redirect: () => null,
}));

const EDITOR = ['mensajeria.plantilla.ver', 'mensajeria.plantilla.editar'];
const CASHIER = ['ventas.venta.ver', 'mensajeria.envio.ver', 'mensajeria.ticket.enviar'];

const LIST = 'GET /ticket-templates/';
const PATCH = 'PATCH /ticket-templates/template-1/';
const PREVIEW = 'POST /ticket-previews/';

const TEMPLATE = {
  id: 'template-1',
  version: 3,
  is_active: true,
  name: 'Ticket de venta',
  header: '*{{negocio}}*',
  body: 'Hola, {{cliente}}.\n{{items}}',
  footer: 'Gracias.',
  template_version: 2,
  is_default: true,
};

const BODY = 'Cuerpo (obligatorio)';

function connectedDevice(connected = true): TestDatabase {
  const db = new TestDatabase(LOCAL_RESOURCES.map(([, local]) => local));
  db.emitStatus({ connected });
  return db;
}

async function renderTemplate(
  permissions: string[],
  routes: Record<string, FakeHandler> = {},
  db = connectedDevice(),
) {
  const { store, api } = await createSignedInStore(permissions, {
    'POST /sync/token/': () => ({
      body: { token: 't', expires_at: '2026-12-26T19:00:00Z', endpoint: 'http://ps.test' },
    }),
    [LIST]: () => ({ body: { count: 1, next: null, results: [TEMPLATE] } }),
    'GET /ticket-templates/template-1/': () => ({ body: TEMPLATE }),
    ...routes,
  });
  await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={() => db.opened()}
      resources={LOCAL_RESOURCES}
    >
      <ResourceListRoute />
    </SyncProvider>,
    store,
  );
  return api;
}

const button = (name: string) => screen.getByRole('button', { name });
const ready = () => screen.findByDisplayValue('Ticket de venta');

afterEach(() => {
  mockRouter.replace.mockClear();
  mockRouter.back.mockClear();
});

describe('quién entra', () => {
  const inMenu = (permissions: string[]) =>
    buildMenu(modules, (permission) => permissions.includes(permission)).some(
      (entry) => entry.href === '/messaging/ticket-template',
    );

  it('aparece en el menú solo para quien puede editarla', () => {
    expect(inMenu(EDITOR)).toBe(true);
    expect(inMenu(['mensajeria.plantilla.ver'])).toBe(false);
    expect(inMenu(CASHIER)).toBe(false);
  });

  it('la dirección escrita a mano tampoco abre sin el permiso', async () => {
    const api = await renderTemplate(CASHIER);

    expect(await screen.findByText('No disponible')).toBeOnTheScreen();
    expect(api.requestsTo(LIST)).toHaveLength(0);
  });
});

describe('edición', () => {
  it('abre directo el formulario con lo guardado y dice qué variables hay', async () => {
    await renderTemplate(EDITOR);
    await ready();

    expect(screen.getByDisplayValue('*{{negocio}}*')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Gracias.')).toBeOnTheScreen();
    expect(
      screen.getByText(
        /\{\{negocio\}\}, \{\{sucursal\}\}, \{\{cliente\}\}, \{\{folio\}\}, \{\{fecha\}\}, \{\{items\}\}, \{\{total\}\}/,
      ),
    ).toBeOnTheScreen();
  });

  it('guarda con su versión y se queda en el formulario', async () => {
    const api = await renderTemplate(EDITOR, {
      [PATCH]: ({ body }) => ({ body: { ...TEMPLATE, ...(body as object), version: 4 } }),
    });
    await ready();

    await fireEvent.changeText(screen.getByLabelText('Pie'), '');
    await fireEvent.changeText(screen.getByLabelText(BODY), 'Total: {{total}}');
    await fireEvent.press(button('Guardar'));

    expect(await screen.findByText('Se guardó Ticket de venta.')).toBeOnTheScreen();
    expect(api.requestsTo(PATCH)[0]?.body).toEqual({
      name: 'Ticket de venta',
      header: '*{{negocio}}*',
      body: 'Total: {{total}}',
      footer: null,
      version: 3,
    });
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('avisa que guardó aunque el formulario se reinicie antes de refrescar la lista', async () => {
    let saved = TEMPLATE;
    let refreshList: () => void = () => undefined;
    await renderTemplate(EDITOR, {
      [LIST]: async () => {
        if (saved !== TEMPLATE) {
          await new Promise<void>((resolve) => {
            refreshList = resolve;
          });
        }
        return { body: { count: 1, next: null, results: [saved] } };
      },
      'GET /ticket-templates/template-1/': () => ({ body: saved }),
      [PATCH]: ({ body }) => {
        saved = { ...TEMPLATE, ...(body as object), version: 4, footer: 'Del servidor.' };
        return { body: saved };
      },
    });
    await ready();
    await fireEvent.changeText(screen.getByLabelText(BODY), 'Otro texto');
    await fireEvent.press(button('Guardar'));
    // El registro nuevo ya reinició el formulario; la lista todavía no llega.
    await screen.findByDisplayValue('Del servidor.');

    await act(async () => refreshList());

    expect(await screen.findByText('Se guardó Ticket de venta.')).toBeOnTheScreen();
  });

  it('una variable que no existe se marca en su campo', async () => {
    await renderTemplate(EDITOR, {
      [PATCH]: () => ({
        status: 400,
        body: {
          code: 'datos_invalidos',
          message: 'Revisa los datos enviados.',
          fields: { body: ['Variables que no existen: precio.'] },
        },
      }),
    });
    await ready();
    await fireEvent.changeText(screen.getByLabelText(BODY), '{{precio}}');
    await fireEvent.press(button('Guardar'));

    expect(await screen.findByText('Variables que no existen: precio.')).toBeOnTheScreen();
  });

  it('si otra persona la cambió antes, lo dice y conserva lo escrito', async () => {
    await renderTemplate(EDITOR, {
      [PATCH]: () => ({
        status: 409,
        body: { code: 'conflicto_version', message: 'Otra persona cambió este registro.' },
      }),
    });
    await ready();
    await fireEvent.changeText(screen.getByLabelText(BODY), 'Mi texto');
    await fireEvent.press(button('Guardar'));

    expect(await screen.findByText('Otra persona cambió este registro.')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Mi texto')).toBeOnTheScreen();
  });

  it('sin historial atrás, cancelar lleva a Inicio', async () => {
    await renderTemplate(EDITOR);
    await ready();
    await fireEvent.press(button('Cancelar'));

    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  it('si la lista falla, lo dice y deja reintentar', async () => {
    await renderTemplate(EDITOR, {
      [LIST]: () => ({
        status: 500,
        body: { code: 'error', message: 'El servicio no está disponible.' },
      }),
    });

    expect(await screen.findByText('El servicio no está disponible.')).toBeOnTheScreen();
    expect(button('Reintentar')).toBeOnTheScreen();
  });
});

describe('vista previa', () => {
  it('manda lo que está escrito, sin guardarlo, y muestra el ticket con sus negritas', async () => {
    const api = await renderTemplate(EDITOR, {
      [PREVIEW]: () => ({ body: { text: '*Papelería Luna*\n\nTotal: $146.50' } }),
    });
    await ready();
    await fireEvent.changeText(screen.getByLabelText(BODY), 'Total: {{total}}');
    await fireEvent.press(button('Vista previa'));

    expect(await screen.findByText('Papelería Luna', { exact: true })).toBeOnTheScreen();
    expect(screen.getByText('Total: $146.50')).toBeOnTheScreen();
    expect(api.requestsTo(PREVIEW)[0]?.body).toEqual({
      header: '*{{negocio}}*',
      body: 'Total: {{total}}',
      footer: 'Gracias.',
    });
    expect(api.requestsTo(PATCH)).toHaveLength(0);

    // La ventana se cierra con su botón o con la cruz: los dos se llaman igual.
    await fireEvent.press(screen.getAllByRole('button', { name: 'Cerrar' })[0]);
    await waitFor(() => expect(screen.queryByText('Total: $146.50')).toBeNull());
    expect(screen.getByDisplayValue('Total: {{total}}')).toBeOnTheScreen();
  });

  it('sin cuerpo no la pide y marca el campo', async () => {
    const api = await renderTemplate(EDITOR);
    await ready();
    await fireEvent.changeText(screen.getByLabelText(BODY), ' ');
    await fireEvent.press(button('Vista previa'));

    expect(await screen.findByText('Este campo es obligatorio.')).toBeOnTheScreen();
    expect(api.requestsTo(PREVIEW)).toHaveLength(0);
  });

  it('una variable que no existe se marca en su campo', async () => {
    await renderTemplate(EDITOR, {
      [PREVIEW]: () => ({
        status: 400,
        body: {
          code: 'datos_invalidos',
          message: 'Revisa los datos enviados.',
          fields: { header: ['Variables que no existen: x.'] },
        },
      }),
    });
    await ready();
    await fireEvent.press(button('Vista previa'));

    expect(await screen.findByText('Variables que no existen: x.')).toBeOnTheScreen();
    expect(screen.queryByTestId('resource-document')).toBeNull();
  });
});

describe('sin conexión', () => {
  const NOTICE =
    '«Plantilla del ticket» se consulta y se guarda con conexión. Se podrá cuando vuelva.';

  it('si no se alcanzó a pedir, lo dice en lugar de esperar para siempre', async () => {
    await renderTemplate(
      EDITOR,
      { [LIST]: () => new Promise(() => undefined) },
      connectedDevice(false),
    );

    expect(await screen.findByText(NOTICE)).toBeOnTheScreen();
  });

  it('si se va con el formulario abierto, conserva lo escrito y no deja guardar ni previsualizar', async () => {
    const db = connectedDevice();
    await renderTemplate(EDITOR, {}, db);
    await ready();
    await fireEvent.changeText(screen.getByLabelText(BODY), 'Mi texto');

    await act(async () => db.emitStatus({ connected: false }));

    expect(screen.getByText(NOTICE)).toBeOnTheScreen();
    expect(button('Guardar')).toBeDisabled();
    expect(button('Vista previa')).toBeDisabled();
    expect(screen.getByDisplayValue('Mi texto')).toBeOnTheScreen();

    await act(async () => db.emitStatus({ connected: true }));
    expect(button('Guardar')).toBeEnabled();
    expect(screen.getByDisplayValue('Mi texto')).toBeOnTheScreen();
  });
});
