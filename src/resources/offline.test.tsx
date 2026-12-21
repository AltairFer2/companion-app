import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { CatalogRow } from '@/core/api';
import { LOCAL_RESOURCES } from '@/core/navigation';
import type { LocalTable } from '@/core/sync';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import type { FakeHandler, MemoryUnitStorage } from '@/core/testing';
import { createMemoryUnitStorage, createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';
import { Button, Text } from '@/ui';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { useResourceList, useSaveResource } from './data';
import { ResourceDetailScreen } from './ResourceDetailScreen';
import { ResourceFormScreen } from './ResourceFormScreen';
import type { ResourceConfig, ResourceRow } from './types';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => false,
  }),
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));

/**
 * Sin red, React Query deja en pausa lo que pide a la API. Un recurso que vive
 * en el dispositivo se tiene que leer y guardar igual.
 */

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};
const config = { path: '/brands/' } as ResourceConfig<ResourceRow & { name: string }>;

function Brands() {
  const list = useResourceList(config, 1, '');
  const save = useSaveResource(config);
  return (
    <>
      <Text>{list.data?.results.map((brand) => brand.name).join(', ') ?? 'cargando'}</Text>
      <Button label="Agregar" onPress={() => save.mutate({ body: { name: 'Scribe' } })} />
    </>
  );
}

describe('recursos sin conexión', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('lee y guarda en el dispositivo aunque no haya red', async () => {
    onlineManager.setOnline(false);
    const db = new TestDatabase([BRANDS]);
    db.seed('ope_marca', { id: 'marca-1', nombre: 'Norma', id_estatus_fk: 1, version: 1 });
    const { store, api } = await createSignedInStore([]);
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={() => db.opened()}
        resources={[['/brands/', BRANDS]]}
      >
        <Brands />
      </SyncProvider>,
      store,
    );

    expect(await screen.findByText('Norma')).toBeTruthy();
    fireEvent.press(screen.getByText('Agregar'));
    expect(await screen.findByText(/Scribe/)).toBeTruthy();
    expect(screen.getByText(/Norma/)).toBeTruthy();
    // Nada de esto habló con la API: se subirá cuando vuelva la conexión.
    await waitFor(() => expect(api.requestsTo('GET /brands/')).toHaveLength(0));
    expect(api.requestsTo('POST /brands/')).toHaveLength(0);
  });
});

/**
 * La app abierta en frío sin conexión: el producto sale de la base local, pero
 * los nombres de las unidades son un catálogo de la API. Se toman de la copia
 * que el equipo guardó cuando los bajó.
 */
describe('unidades de medida al abrir sin conexión', () => {
  const UNITS: CatalogRow[] = [
    { id: 1, key: 'pieza', name: 'Pieza' },
    { id: 2, key: 'kilogramo', name: 'Kilogramo' },
  ];
  const PERMISSIONS = ['catalogo.producto.ver', 'catalogo.producto.editar'];
  const UNIT_FIELD = { name: 'Unidad de medida (obligatorio)' };

  beforeEach(async () => {
    onlineManager.setOnline(false);
    await setWindowWidth(EXPANDED_TEST_WIDTH);
  });
  afterEach(() => onlineManager.setOnline(true));

  function productsResource() {
    const resolved = findResource('catalog', 'products');
    if (!resolved) {
      throw new Error('El recurso de productos no está registrado.');
    }
    return resolved;
  }

  function databaseWithNotebook(): TestDatabase {
    const db = new TestDatabase(LOCAL_RESOURCES.map(([, local]) => local));
    db.seed('ope_producto', {
      id: 'producto-1',
      nombre: 'Cuaderno',
      id_tipo_producto_fk: 1,
      id_unidad_medida_fk: 1,
      controla_inventario: 1,
      id_estatus_fk: 1,
      version: 1,
    });
    db.seed('ope_variante', {
      id: 'variante-1',
      id_producto_fk: 'producto-1',
      sku: 'CUA',
      precio: '10.00',
      costo: '5.0000',
      id_estatus_fk: 1,
      version: 1,
    });
    return db;
  }

  async function renderOffline(
    screenOf: (resolved: ReturnType<typeof productsResource>) => React.ReactElement,
    db: TestDatabase,
    unitStorage: MemoryUnitStorage,
    routes: Record<string, FakeHandler> = {},
  ) {
    const { store, api } = await createSignedInStore(PERMISSIONS, routes);
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={() => db.opened()}
        resources={LOCAL_RESOURCES}
      >
        {screenOf(productsResource())}
      </SyncProvider>,
      store,
      unitStorage,
    );
    return api;
  }

  const detail = ({ resource, basePath }: ReturnType<typeof productsResource>) => (
    <ResourceDetailScreen basePath={basePath} config={resource} id="producto-1" />
  );
  const form = ({ resource, basePath }: ReturnType<typeof productsResource>) => (
    <ResourceFormScreen basePath={basePath} config={resource} id="producto-1" />
  );
  const savedUnitOf = (db: TestDatabase) =>
    db.get<{ unit: number; name: string }>(
      'SELECT id_unidad_medida_fk AS unit, nombre AS name FROM ope_producto WHERE id = ?',
      ['producto-1'],
    );

  it('con las unidades ya guardadas, el detalle nombra la unidad del producto', async () => {
    const api = await renderOffline(detail, databaseWithNotebook(), createMemoryUnitStorage(UNITS));

    expect(await screen.findByRole('heading', { name: 'Cuaderno' })).toBeOnTheScreen();
    expect(await screen.findByText('Pieza')).toBeOnTheScreen();
    // El nombre salió del equipo: la API no recibió la petición de catálogos.
    expect(api.requestsTo('GET /catalogs/')).toHaveLength(0);
  });

  it('con las unidades ya guardadas, el formulario muestra la unidad y deja elegir otra', async () => {
    const db = databaseWithNotebook();
    await renderOffline(form, db, createMemoryUnitStorage(UNITS));

    const unit = await screen.findByRole('combobox', UNIT_FIELD);
    await waitFor(() => expect(unit).toHaveAccessibilityValue({ text: 'Pieza' }));
    await fireEvent.press(unit);
    expect(screen.getByRole('radio', { name: 'Pieza' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Kilogramo' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () => expect(await savedUnitOf(db)).toMatchObject({ unit: 2 }));
  });

  it('sin copia guardada no hay opciones, y guardar conserva la unidad que tenía el producto', async () => {
    const db = databaseWithNotebook();
    await renderOffline(form, db, createMemoryUnitStorage());

    await fireEvent.press(await screen.findByRole('combobox', UNIT_FIELD));
    expect(screen.getByText('No hay opciones')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Cuaderno rayado');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(async () =>
      expect(await savedUnitOf(db)).toEqual({ unit: 1, name: 'Cuaderno rayado' }),
    );
  });

  it('con el formulario abierto, al volver la conexión ofrece las unidades vigentes, renueva la copia y conserva la elegida', async () => {
    // En Android React Query no sabe del estado de la red: la consulta sale y falla.
    onlineManager.setOnline(true);
    const savedUnits: CatalogRow[] = [UNITS[0], { id: 2, key: 'kilogramo', name: 'Kilo' }];
    const currentUnits: CatalogRow[] = [...UNITS, { id: 6, key: 'caja', name: 'Caja' }];
    const storage = createMemoryUnitStorage(savedUnits);
    const db = databaseWithNotebook();
    let reachable = false;
    const api = await renderOffline(form, db, storage, {
      'GET /catalogs/': () => {
        if (!reachable) {
          throw new TypeError('Network request failed');
        }
        return { body: { units: currentUnits } };
      },
    });
    const unitField = () => screen.getByRole('combobox', UNIT_FIELD);

    // Sin red: la persona elige una unidad de la copia guardada.
    await fireEvent.press(await screen.findByRole('combobox', UNIT_FIELD));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Kilo' }));
    expect(unitField()).toHaveAccessibilityValue({ text: 'Kilo' });
    await waitFor(() => expect(api.requestsTo('GET /catalogs/')).not.toHaveLength(0));
    const failedRequests = api.requestsTo('GET /catalogs/').length;

    // Vuelve la conexión con la misma pantalla abierta, sin navegar.
    reachable = true;
    await act(async () => db.emitStatus({ connected: true }));

    await waitFor(() => expect(unitField()).toHaveAccessibilityValue({ text: 'Kilogramo' }));
    expect(api.requestsTo('GET /catalogs/')).toHaveLength(failedRequests + 1);
    await fireEvent.press(unitField());
    expect(screen.getByRole('radio', { name: 'Kilogramo' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Caja' })).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: 'Kilo' })).toBeNull();
    expect(storage.current()).toEqual(currentUnits);
  });
});
