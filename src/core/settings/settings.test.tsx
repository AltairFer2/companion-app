/**
 * Lo que cada quien ajusta: su perfil, el tema ligado a su cuenta y los datos
 * del negocio, contra una API simulada.
 */
import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ImagePickerResult } from 'expo-image-picker';
import { launchImageLibraryAsync } from 'expo-image-picker';

import type { SessionSummary } from '@/core/api';
import type { LocalTable } from '@/core/sync';
import { LeaveGuardProvider, SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler } from '@/core/testing';
import {
  createGrant,
  createMemorySaleModeStorage,
  createSignedInStore,
  createSummary,
  renderWithApp,
} from '@/core/testing';
import { ThemeToggle } from '@/ui';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { BusinessScreen } from './BusinessScreen';
import { ProfileScreen } from './ProfileScreen';
import type { SaleMode, SaleModeStorage } from './saleModeStorage.types';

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

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));

const mockLaunch = jest.mocked(launchImageLibraryAsync);

const THEME_LIGHT = 2;
const PHOTO_PATH = '/api/v1/media/business-1/foto.jpg';
const BUSINESS_PERMISSIONS = ['organizacion.negocio.ver', 'organizacion.negocio.editar'];

/** La API responde un cambio de perfil con el resumen ya actualizado. */
const saveProfile: FakeHandler = ({ body }) => {
  const summary = createSummary();
  return { body: { ...summary, user: { ...summary.user, ...(body as object) } } };
};

function summaryWith(user: Partial<SessionSummary['user']>): SessionSummary {
  const summary = createSummary();
  return { ...summary, user: { ...summary.user, ...user } };
}

async function renderProfile(routes: Record<string, FakeHandler> = {}) {
  const { store, api } = await createSignedInStore([], {
    'PATCH /auth/me/': saveProfile,
    ...routes,
  });
  await renderWithApp(<ProfileScreen />, store);
  return api;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('ProfileScreen', () => {
  it('presenta a la persona con su rol y su negocio', async () => {
    await renderProfile();

    expect(screen.getByRole('heading', { name: 'Ana López' })).toBeOnTheScreen();
    expect(screen.getByText('Administrador en Papelería Luna')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('ana@example.com')).toBeDisabled();
  });

  it('el texto de la portada ocupa el ancho libre para que un negocio largo salte de línea', async () => {
    await renderProfile();

    // Sin `flex-1`, en Android el subtítulo se corta en el borde de la portada.
    let node = screen.getByText('Administrador en Papelería Luna').parent;
    while (node && !String(node.props.className ?? '').includes('flex-col')) node = node.parent;
    expect(String(node?.props.className).split(/\s+/)).toContain('flex-1');
  });

  it('guarda el nombre nuevo y lo confirma', async () => {
    const api = await renderProfile();
    expect(screen.getByRole('button', { name: 'Guardar nombre' })).toBeDisabled();

    await fireEvent.changeText(screen.getByDisplayValue('Ana López'), '  Ana María López ');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar nombre' }));

    await waitFor(() => expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(1));
    expect(api.requestsTo('PATCH /auth/me/')[0]?.body).toEqual({ name: 'Ana María López' });
    expect(await screen.findByText('Tu perfil se actualizó.')).toBeOnTheScreen();
    expect(await screen.findByRole('heading', { name: 'Ana María López' })).toBeOnTheScreen();
  });

  it('no deja guardar un nombre vacío', async () => {
    const api = await renderProfile();

    await fireEvent.changeText(screen.getByDisplayValue('Ana López'), '   ');

    expect(screen.getByText('Este campo es obligatorio.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Guardar nombre' })).toBeDisabled();
    expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(0);
  });

  it('sube la foto elegida y guarda su ruta en el perfil', async () => {
    mockLaunch.mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///cache/foto.jpg',
          fileName: 'foto.jpg',
          mimeType: 'image/jpeg',
          fileSize: 2048,
          width: 10,
          height: 10,
        },
      ],
    } as ImagePickerResult);
    const api = await renderProfile({
      'POST /files/': () => ({ status: 201, body: { id: 'file-1', url: PHOTO_PATH } }),
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Elegir imagen: Foto de perfil' }));

    await waitFor(() => expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(1));
    expect(api.requestsTo('POST /files/')[0]?.body).toBeInstanceOf(FormData);
    expect(api.requestsTo('PATCH /auth/me/')[0]?.body).toEqual({ photo_url: PHOTO_PATH });
  });

  it('si la imagen no se pudo subir lo dice y no cambia el perfil', async () => {
    mockLaunch.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/foto.jpg', fileName: 'foto.jpg', mimeType: 'image/jpeg' }],
    } as ImagePickerResult);
    const api = await renderProfile({
      'POST /files/': () => ({
        status: 422,
        body: { code: 'imagen_no_admitida', message: 'Ese archivo no es una imagen admitida.' },
      }),
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Elegir imagen: Portada' }));

    expect(await screen.findByText('Ese archivo no es una imagen admitida.')).toBeOnTheScreen();
    expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(0);
  });

  it('guarda el icono elegido', async () => {
    const api = await renderProfile();

    await fireEvent.press(screen.getByRole('radio', { name: 'Tienda' }));

    await waitFor(() => expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(1));
    expect(api.requestsTo('PATCH /auth/me/')[0]?.body).toEqual({ icon: 'storefront' });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Tienda' })).toBeChecked());
  });

  it('si la API rechaza el cambio muestra su mensaje', async () => {
    await renderProfile({
      'PATCH /auth/me/': () => ({
        status: 422,
        body: { code: 'tema_desconocido', message: 'Ese cambio no se pudo guardar.' },
      }),
    });

    await fireEvent.press(screen.getByRole('radio', { name: 'Café' }));

    expect(await screen.findByText('Ese cambio no se pudo guardar.')).toBeOnTheScreen();
  });
});

describe('tema ligado a la cuenta', () => {
  it('al elegir otro tema lo guarda en el perfil', async () => {
    const api = await renderProfile();
    expect(screen.getByRole('radio', { name: 'Oscuro' })).toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: 'Claro' }));

    await waitFor(() => expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(1));
    expect(api.requestsTo('PATCH /auth/me/')[0]?.body).toEqual({ theme_id: THEME_LIGHT });
    expect(screen.getByRole('radio', { name: 'Claro' })).toBeChecked();
  });

  it('con sesión abierta manda el tema guardado en la cuenta, sin volver a guardarlo', async () => {
    const { store, api } = await createSignedInStore([], {
      'POST /auth/refresh/': () => ({
        body: { ...createGrant(), summary: summaryWith({ theme_id: THEME_LIGHT }) },
      }),
    });

    await renderWithApp(<ThemeToggle variant="segmented" />, store);

    expect(screen.getByRole('radio', { name: 'Claro' })).toBeChecked();
    expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(0);
  });

  it('si el tema no se pudo guardar lo avisa y lo deja puesto en este equipo', async () => {
    await renderProfile({
      'PATCH /auth/me/': () => ({
        status: 503,
        body: { code: 'no_disponible', message: 'El servicio no está disponible.' },
      }),
    });

    await fireEvent.press(screen.getByRole('radio', { name: 'Claro' }));

    expect(await screen.findByText('El servicio no está disponible.')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Claro' })).toBeChecked();
  });
});

describe('BusinessScreen', () => {
  const BUSINESS = {
    id: 'business-1',
    version: 4,
    is_active: true,
    name: 'Papelería Luna',
    business_type_id: 1,
    currency_id: 1,
    time_zone_id: 1,
    logo_url: null,
    phone: null,
    address: null,
  };

  async function renderBusiness(routes: Record<string, FakeHandler> = {}) {
    const { store, api } = await createSignedInStore(BUSINESS_PERMISSIONS, {
      'GET /catalogs/': () => ({
        body: {
          business_types: [{ id: 1, key: 'papeleria', name: 'Papelería' }],
          time_zones: [{ id: 1, key: 'America/Mexico_City', name: 'Centro (Ciudad de México)' }],
        },
      }),
      'GET /businesses/business-1/': () => ({ body: BUSINESS }),
      ...routes,
    });
    await renderWithApp(<BusinessScreen basePath="/" />, store);
    return api;
  }

  it('guarda los datos con su versión y refresca la sesión, sin salir de la pantalla', async () => {
    const renamed = { ...createSummary(BUSINESS_PERMISSIONS) };
    renamed.business = { ...renamed.business, name: 'Papelería Luna Centro' };
    const api = await renderBusiness({
      'PATCH /businesses/business-1/': ({ body }) => ({
        body: { ...BUSINESS, ...(body as object), version: 5 },
      }),
      'GET /auth/me/': () => ({ body: renamed }),
    });
    await screen.findByDisplayValue('Papelería Luna');

    await fireEvent.changeText(
      screen.getByLabelText('Nombre (obligatorio)'),
      'Papelería Luna Centro',
    );
    await fireEvent.changeText(screen.getByLabelText('Teléfono'), '5512345678');
    await fireEvent.changeText(screen.getByLabelText('Dirección'), 'Av. Juárez 10, Centro');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('PATCH /businesses/business-1/')).toHaveLength(1));
    expect(api.requestsTo('PATCH /businesses/business-1/')[0]?.body).toEqual({
      logo_url: null,
      name: 'Papelería Luna Centro',
      business_type_id: 1,
      time_zone_id: 1,
      phone: '5512345678',
      address: 'Av. Juárez 10, Centro',
      version: 4,
    });
    await waitFor(() => expect(api.requestsTo('GET /auth/me/')).toHaveLength(1));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('pinta junto al campo el error que devuelve la API', async () => {
    await renderBusiness({
      'PATCH /businesses/business-1/': () => ({
        status: 400,
        body: {
          code: 'datos_invalidos',
          message: 'Revisa los datos enviados.',
          fields: { phone: ['Escribe un teléfono válido.'] },
        },
      }),
    });
    await screen.findByDisplayValue('Papelería Luna');

    await fireEvent.changeText(screen.getByLabelText('Teléfono'), 'abc');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Escribe un teléfono válido.')).toBeOnTheScreen();
  });
});

describe('Tus negocios', () => {
  const OTHER_BUSINESS = createGrant([], 2);
  OTHER_BUSINESS.summary.business = {
    ...OTHER_BUSINESS.summary.business,
    id: 'business-2',
    name: 'Papelería Sol',
  };
  const CATALOGS: FakeHandler = () => ({
    body: {
      business_types: [
        { id: 1, key: 'papeleria', name: 'Papelería' },
        { id: 2, key: 'ferreteria', name: 'Ferretería' },
      ],
      time_zones: [{ id: 1, key: 'america/mexico_city', name: 'Centro' }],
    },
  });

  async function renderBusinesses() {
    return renderProfile({
      'POST /auth/switch/': () => ({ body: OTHER_BUSINESS }),
      'GET /catalogs/': CATALOGS,
    });
  }

  it('muestra en cuál está y ofrece entrar a los demás', async () => {
    await renderBusinesses();

    expect(screen.getByText('Estás aquí')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Entrar a Papelería Sol' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Entrar a Papelería Luna' })).toBeNull();
  });

  it('entra a otro negocio sin volver a iniciar sesión y empieza en su inicio', async () => {
    const api = await renderBusinesses();

    await fireEvent.press(screen.getByRole('button', { name: 'Entrar a Papelería Sol' }));

    await waitFor(() => expect(api.requestsTo('POST /auth/switch/')).toHaveLength(1));
    expect(api.requestsTo('POST /auth/switch/')[0]?.body).toEqual({ tenant_id: 'business-2' });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
  });

  it('registra un negocio nuevo con su giro y entra a él', async () => {
    const api = await renderBusinesses();

    await fireEvent.press(screen.getByRole('button', { name: 'Agregar negocio' }));
    await fireEvent.changeText(
      await screen.findByLabelText('Nombre del negocio (obligatorio)'),
      'Ferretería El Clavo',
    );
    await fireEvent.press(screen.getByRole('combobox', { name: 'Giro del negocio (obligatorio)' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Ferretería' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Crear y entrar' }));

    await waitFor(() => expect(api.requestsTo('POST /auth/switch/')).toHaveLength(1));
    expect(api.requestsTo('POST /auth/switch/')[0]?.body).toEqual({
      business: { name: 'Ferretería El Clavo', business_type_id: 2, time_zone_id: 1 },
    });
  });

  describe('con cambios sin subir en el negocio actual', () => {
    const BRANDS: LocalTable = {
      table: 'ope_marca',
      fields: { name: { column: 'nombre', type: 'text' } },
    };
    const LEAVE_DIALOG = 'sync-leave-dialog';
    const ENTER = { name: 'Entrar a Papelería Sol' };

    /** El perfil con la base del negocio abierta y un guardado que no ha subido. */
    async function renderWithPending() {
      const db = new TestDatabase([BRANDS]);
      db.enqueue([
        {
          table: 'ope_marca',
          id: 'marca-1',
          op: UpdateType.PUT,
          opData: { nombre: 'Norma', id_estatus_fk: 1 },
          clientId: 1,
        } as unknown as CrudEntry,
      ]);
      const { store, api } = await createSignedInStore([], {
        'PATCH /auth/me/': saveProfile,
        'POST /auth/switch/': () => ({ body: OTHER_BUSINESS }),
        'GET /catalogs/': CATALOGS,
        'POST /sync/token/': () => ({
          body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
        }),
      });
      await renderWithApp(
        <LeaveGuardProvider>
          <SyncProvider
            dbName="prueba"
            onLocalChange={jest.fn()}
            open={() => db.opened()}
            resources={[['/brands/', BRANDS]]}
          >
            <ProfileScreen />
          </SyncProvider>
        </LeaveGuardProvider>,
        store,
      );
      await screen.findByRole('button', ENTER);
      return { api, db };
    }

    it('antes de entrar a otro negocio pregunta, y cancelar no cambia de negocio', async () => {
      const { api } = await renderWithPending();

      await fireEvent.press(screen.getByRole('button', ENTER));

      expect(await screen.findByTestId(LEAVE_DIALOG)).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Sincronizar antes' })).toBeOnTheScreen();
      expect(api.requestsTo('POST /auth/switch/')).toHaveLength(0);
      await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
      expect(screen.queryByTestId(LEAVE_DIALOG)).toBeNull();
      expect(api.requestsTo('POST /auth/switch/')).toHaveLength(0);
    });

    it('«Cambiar de todos modos» entra al otro negocio y deja la cola de este en su base', async () => {
      const { api, db } = await renderWithPending();
      await fireEvent.press(screen.getByRole('button', ENTER));
      await screen.findByTestId(LEAVE_DIALOG);

      await fireEvent.press(screen.getByRole('button', { name: 'Cambiar de todos modos' }));

      await waitFor(() => expect(api.requestsTo('POST /auth/switch/')).toHaveLength(1));
      await waitFor(() => expect(db.closed).toBe(true));
      expect(db.cleared).toBe(false);
      expect(db.queued).toHaveLength(1);
    });

    it('registrar otro negocio también pregunta antes de abrir su formulario', async () => {
      await renderWithPending();

      await fireEvent.press(screen.getByRole('button', { name: 'Agregar negocio' }));

      expect(await screen.findByTestId(LEAVE_DIALOG)).toBeOnTheScreen();
      expect(screen.queryByLabelText('Nombre del negocio (obligatorio)')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Cambiar de todos modos' }));
      expect(await screen.findByLabelText('Nombre del negocio (obligatorio)')).toBeOnTheScreen();
    });
  });
});

describe('forma de vender', () => {
  const FULL = 'Venta completa';
  const QUICK = 'Venta rápida';
  const option = (name: string) => screen.getByRole('radio', { name });

  async function renderProfileOn(storage: SaleModeStorage) {
    const { store, api } = await createSignedInStore([], { 'PATCH /auth/me/': saveProfile });
    await renderWithApp(<ProfileScreen />, store, undefined, storage);
    return api;
  }

  it('de fábrica es la venta completa', async () => {
    await renderProfileOn(createMemorySaleModeStorage());

    await waitFor(() => expect(option(FULL)).toBeChecked());
    expect(option(QUICK)).not.toBeChecked();
    expect(screen.getByText(/Se recuerda en este equipo, no en tu cuenta\./)).toBeOnTheScreen();
  });

  it('un equipo que ya eligió la venta rápida la muestra elegida', async () => {
    await renderProfileOn(createMemorySaleModeStorage('quick'));

    await waitFor(() => expect(option(QUICK)).toBeChecked());
    expect(option(FULL)).not.toBeChecked();
  });

  it('elegirla la recuerda en el equipo y no cambia nada de la cuenta', async () => {
    const storage = createMemorySaleModeStorage();
    const api = await renderProfileOn(storage);
    await waitFor(() => expect(option(FULL)).toBeChecked());

    await fireEvent.press(option(QUICK));

    expect(option(QUICK)).toBeChecked();
    expect(storage.current()).toBe('quick');

    await fireEvent.press(option(FULL));

    expect(option(FULL)).toBeChecked();
    expect(storage.current()).toBe('full');
    // Es del equipo: el perfil no se toca.
    expect(api.requestsTo('PATCH /auth/me/')).toHaveLength(0);
  });

  it('lo elegido mientras el equipo todavía lee lo recordado no se pierde', async () => {
    let release: (mode: SaleMode | null) => void = () => undefined;
    const storage: SaleModeStorage = {
      read: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      write: jest.fn(() => Promise.resolve()),
    };
    await renderProfileOn(storage);
    // Mientras no se sabe, se muestra la de fábrica.
    expect(option(FULL)).toBeChecked();

    await fireEvent.press(option(QUICK));
    await act(async () => release('full'));

    expect(option(QUICK)).toBeChecked();
    expect(storage.write).toHaveBeenCalledWith('quick');
  });

  it('si el equipo no puede guardarla, la elección vale mientras la app siga abierta', async () => {
    const forgetful: SaleModeStorage = {
      read: () => Promise.resolve(null),
      write: () => Promise.resolve(),
    };
    await renderProfileOn(forgetful);
    await waitFor(() => expect(option(FULL)).toBeChecked());

    await fireEvent.press(option(QUICK));

    expect(option(QUICK)).toBeChecked();
  });
});
