/**
 * Las pantallas genéricas, probadas con la configuración real de productos
 * contra una API simulada: lo que aquí pasa vale para cualquier recurso.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ImagePickerResult } from 'expo-image-picker';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { useState } from 'react';

import type { FakeHandler } from '@/core/testing';
import { createSignedInStore, renderWithApp, TEST_API_URL } from '@/core/testing';
import { findResource } from '@/modules';
import { Text } from '@/ui';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { ResourceDetailScreen } from './ResourceDetailScreen';
import { ResourceFormScreen } from './ResourceFormScreen';
import { ResourceListScreen } from './ResourceListScreen';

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

const IMAGE_PATH = '/api/v1/media/business-1/cuaderno.png';
const CREATE_CATEGORY = 'catalogo.categoria.crear';

const ALL_PERMISSIONS = [
  'catalogo.producto.ver',
  'catalogo.producto.crear',
  'catalogo.producto.editar',
  'catalogo.producto.inactivar',
];

const NOTEBOOK = {
  id: 'product-1',
  version: 3,
  is_active: true,
  name: 'Cuaderno',
  description: null,
  category: 'category-1',
  category_name: 'Papelería',
  product_type_id: 1,
  unit_id: 1,
  tracks_inventory: true,
  tax_ids: ['tax-1'],
  variants: [{ id: 'variant-1', name: null, sku: 'CUA', price: '116.00', cost: '80.0000' }],
};
const PEN = {
  ...NOTEBOOK,
  id: 'product-2',
  name: 'Pluma',
  brand_name: 'Bic',
  variants: [
    { id: 'variant-2', name: 'Azul', sku: 'PLU-A', price: '8.50', cost: '4.0000' },
    { id: 'variant-3', name: 'Roja', sku: 'PLU-R', price: '9.00', cost: '4.0000' },
  ],
};

const SHARED_ROUTES: Record<string, FakeHandler> = {
  'GET /catalogs/': () => ({
    body: {
      units: [
        { id: 1, key: 'pieza', name: 'Pieza' },
        { id: 2, key: 'kilogramo', name: 'Kilogramo' },
      ],
    },
  }),
  'GET /categories/': () => ({
    body: { count: 1, results: [{ id: 'category-1', name: 'Papelería' }] },
  }),
  'GET /brands/': () => ({ body: { count: 1, results: [{ id: 'brand-1', name: 'Scribe' }] } }),
  'GET /products/': () => ({ body: { count: 2, results: [NOTEBOOK, PEN] } }),
  'GET /products/product-1/': () => ({ body: NOTEBOOK }),
};

function productsResource() {
  const resolved = findResource('catalog', 'products');
  if (!resolved) {
    throw new Error('El recurso de productos no está registrado.');
  }
  return resolved;
}

async function renderList(
  permissions: string[],
  routes: Record<string, FakeHandler> = {},
  { asTiles = false }: { asTiles?: boolean } = {},
) {
  const { store, api } = await createSignedInStore(permissions, { ...SHARED_ROUTES, ...routes });
  const { resource, basePath } = productsResource();
  // La tabla se prueba con los productos sin mosaicos: es la vista de cualquier otro recurso.
  const config = asTiles ? resource : { ...resource, tiles: undefined, filter: undefined };
  await renderWithApp(<ResourceListScreen basePath={basePath} config={config} />, store);
  return api;
}

async function renderForm(
  routes: Record<string, FakeHandler> = {},
  id?: string,
  permissions: string[] = ALL_PERMISSIONS,
) {
  const { store, api } = await createSignedInStore(permissions, {
    ...SHARED_ROUTES,
    ...routes,
  });
  const { resource, basePath } = productsResource();
  await renderWithApp(<ResourceFormScreen basePath={basePath} config={resource} id={id} />, store);
  return api;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('ResourceListScreen', () => {
  it('muestra las filas con sus columnas y el total', async () => {
    const api = await renderList(ALL_PERMISSIONS);

    expect(await screen.findByText('Cuaderno')).toBeOnTheScreen();
    expect(screen.getByRole('heading', { name: 'Productos' })).toBeOnTheScreen();
    expect(screen.getByText('2 en total')).toBeOnTheScreen();
    expect(screen.getByText('$116.00')).toBeOnTheScreen();
    expect(screen.getByText('$8.50 a $9.00')).toBeOnTheScreen();
    expect(screen.getAllByText('Papelería')).toHaveLength(2);
    expect(api.requestsTo('GET /products/')[0]?.query).toEqual({ page: '1', page_size: '25' });
  });

  it('muestra la miniatura de cada producto, con su imagen si la tiene', async () => {
    await renderList(ALL_PERMISSIONS, {
      'GET /products/': () => ({
        body: { count: 2, results: [{ ...NOTEBOOK, image_url: IMAGE_PATH }, PEN] },
      }),
    });

    expect(await screen.findByRole('img', { name: 'Imagen de Cuaderno' })).toBeOnTheScreen();
    expect(screen.getByRole('img', { name: 'Imagen de Pluma' })).toBeOnTheScreen();
    // La dirección se arma con la API de la sesión; quien no tiene imagen no pide ninguna.
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.split(`${TEST_API_URL}${IMAGE_PATH}`)).toHaveLength(2);
  });

  it('con todos los permisos ofrece crear, editar e inactivar', async () => {
    await renderList(ALL_PERMISSIONS);
    await screen.findByText('Cuaderno');

    await fireEvent.press(screen.getByRole('button', { name: 'Nuevo producto' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Cuaderno' }));

    expect(mockRouter.push).toHaveBeenNthCalledWith(1, '/catalog/products/new');
    expect(mockRouter.push).toHaveBeenNthCalledWith(2, '/catalog/products/product-1/edit');
    expect(screen.getByRole('button', { name: 'Inactivar Pluma' })).toBeOnTheScreen();
  });

  it('con solo el permiso de ver no muestra ninguna acción', async () => {
    await renderList(['catalogo.producto.ver']);
    await screen.findByText('Cuaderno');

    expect(screen.queryByRole('button', { name: 'Nuevo producto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar Cuaderno' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Inactivar Cuaderno' })).toBeNull();
  });

  it('inactivar pide confirmación y luego llama a la API', async () => {
    const api = await renderList(ALL_PERMISSIONS, {
      'DELETE /products/product-1/': () => ({ status: 204 }),
    });
    await screen.findByText('Cuaderno');

    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar Cuaderno' }));
    expect(screen.getByText('¿Inactivar Cuaderno?')).toBeOnTheScreen();
    expect(api.requestsTo('DELETE /products/product-1/')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar' }));

    await waitFor(() => expect(api.requestsTo('DELETE /products/product-1/')).toHaveLength(1));
    expect(await screen.findByText('Se inactivó Cuaderno.')).toBeOnTheScreen();
    // La lista se vuelve a pedir para dejar de mostrar lo inactivo.
    await waitFor(() => expect(api.requestsTo('GET /products/').length).toBeGreaterThan(1));
  });

  it('busca en la API con lo que la persona escribe', async () => {
    const api = await renderList(ALL_PERMISSIONS);
    await screen.findByText('Cuaderno');

    await fireEvent.changeText(
      screen.getByLabelText('Buscar producto por nombre, marca o SKU'),
      ' pluma ',
    );

    await waitFor(() =>
      expect(api.requestsTo('GET /products/').at(-1)?.query).toMatchObject({ search: 'pluma' }),
    );
  });

  it('una lista vacía lo dice con palabras', async () => {
    await renderList(ALL_PERMISSIONS, {
      'GET /products/': () => ({ body: { count: 0, results: [] } }),
    });

    expect(await screen.findByRole('heading', { name: 'No hay productos' })).toBeOnTheScreen();
  });

  it('si la API falla muestra su mensaje y deja reintentar', async () => {
    await renderList(ALL_PERMISSIONS, {
      'GET /products/': () => ({
        status: 403,
        body: { code: 'permission_denied', message: 'No tienes permiso para esta acción.' },
      }),
    });

    expect(await screen.findByText('No tienes permiso para esta acción.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeOnTheScreen();
  });
});

describe('importar desde la lista', () => {
  const EMPTY_LIST = { 'GET /products/': () => ({ body: { count: 0, results: [] } }) };

  it('quien puede crear ve el botón y lleva a la importación', async () => {
    await renderList(ALL_PERMISSIONS, EMPTY_LIST);

    fireEvent.press(await screen.findByRole('button', { name: 'Importar' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/import');
  });

  it('quien solo consulta no ve el botón', async () => {
    await renderList(['catalogo.producto.ver'], EMPTY_LIST);

    await screen.findByText('No hay productos');
    expect(screen.queryByRole('button', { name: 'Importar' })).toBeNull();
  });
});

describe('ResourceFormScreen', () => {
  it('no envía nada mientras falten campos obligatorios', async () => {
    const api = await renderForm();

    await fireEvent.press(await screen.findByRole('button', { name: 'Guardar' }));

    expect((await screen.findAllByText('Este campo es obligatorio.')).length).toBeGreaterThan(0);
    expect(api.requestsTo('POST /products/')).toHaveLength(0);
  });

  it('crea un producto con solo su nombre y su precio', async () => {
    const api = await renderForm({
      'POST /products/': ({ body }) => ({
        status: 201,
        body: { ...(body as object), id: 'product-9', version: 1 },
      }),
    });
    await screen.findByRole('heading', { name: 'Nuevo producto' });

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Libreta');
    await fireEvent.changeText(screen.getByLabelText('Precio de venta (obligatorio)'), '45.5');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('POST /products/')).toHaveLength(1));
    // Sin SKU la API asigna el siguiente; la unidad ya venía en «Pieza». La ganancia no viaja.
    expect(api.requestsTo('POST /products/')[0]?.body).toEqual({
      name: 'Libreta',
      image_url: null,
      description: null,
      category: null,
      brand: null,
      is_service: false,
      unit_id: 1,
      variants: [{ sku: null, name: null, price: '45.50' }],
    });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/catalog/products'));
    expect(await screen.findByText('Se guardó Libreta.')).toBeOnTheScreen();
  });

  it('un servicio se marca en el formulario y viaja así a la API', async () => {
    const api = await renderForm({
      'POST /products/': ({ body }) => ({
        status: 201,
        body: { ...(body as object), id: 'product-9', version: 1 },
      }),
    });
    await screen.findByRole('heading', { name: 'Nuevo producto' });

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Copia carta');
    await fireEvent.changeText(screen.getByLabelText('Precio de venta (obligatorio)'), '2');
    await fireEvent.press(screen.getByRole('switch', { name: 'Es un servicio' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('POST /products/')).toHaveLength(1));
    expect(api.requestsTo('POST /products/')[0]?.body).toMatchObject({
      name: 'Copia carta',
      is_service: true,
    });
  });

  it('al editar carga el registro y lo envía con su versión', async () => {
    const api = await renderForm(
      {
        'PATCH /products/product-1/': ({ body }) => ({
          body: { ...NOTEBOOK, ...(body as object), version: 4 },
        }),
      },
      'product-1',
    );

    expect(await screen.findByDisplayValue('Cuaderno')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('CUA')).toBeOnTheScreen();

    await fireEvent.changeText(
      screen.getByLabelText('Nombre (obligatorio)'),
      'Cuaderno profesional',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('PATCH /products/product-1/')).toHaveLength(1));
    expect(api.requestsTo('PATCH /products/product-1/')[0]?.body).toMatchObject({
      name: 'Cuaderno profesional',
      version: 3,
      category: 'category-1',
      variants: [{ id: 'variant-1', sku: 'CUA', name: null, price: '116.00', cost: '80.0000' }],
    });
  });

  it('quien se va mientras se guarda no retrocede desde la pantalla a la que llegó', async () => {
    let answer: () => void = () => undefined;
    let goElsewhere: () => void = () => undefined;
    const { store, api } = await createSignedInStore(ALL_PERMISSIONS, {
      ...SHARED_ROUTES,
      'PATCH /products/product-1/': async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return { body: { ...NOTEBOOK, version: 4 } };
      },
    });
    const { resource, basePath } = productsResource();
    // La app sigue, con su sesión y sus avisos; solo cambia la pantalla.
    function Host() {
      const [elsewhere, setElsewhere] = useState(false);
      goElsewhere = () => setElsewhere(true);
      return elsewhere ? (
        <Text>Otra pantalla</Text>
      ) : (
        <ResourceFormScreen basePath={basePath} config={resource} id="product-1" />
      );
    }
    await renderWithApp(<Host />, store);
    await screen.findByDisplayValue('Cuaderno');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.requestsTo('PATCH /products/product-1/')).toHaveLength(1));

    await act(async () => goElsewhere());
    expect(screen.getByText('Otra pantalla')).toBeOnTheScreen();
    await act(async () => answer());

    expect(await screen.findByText('Se guardó Cuaderno.')).toBeOnTheScreen();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('pinta junto a cada campo los errores que devuelve la API', async () => {
    await renderForm(
      {
        'PATCH /products/product-1/': () => ({
          status: 400,
          body: {
            code: 'datos_invalidos',
            message: 'Revisa los datos enviados.',
            fields: { variants: [{ sku: ['Ese SKU ya está en uso.'] }] },
          },
        }),
      },
      'product-1',
    );
    await screen.findByDisplayValue('Cuaderno');

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Revisa los datos enviados.')).toBeOnTheScreen();
    expect(await screen.findByText('Ese SKU ya está en uso.')).toBeOnTheScreen();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('sube la imagen elegida y la envía con el producto', async () => {
    mockLaunch.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///cache/cuaderno.png', fileName: 'cuaderno.png', mimeType: 'image/png' },
      ],
    } as ImagePickerResult);
    const api = await renderForm(
      {
        'POST /files/': () => ({ status: 201, body: { id: 'file-1', url: IMAGE_PATH } }),
        'PATCH /products/product-1/': ({ body }) => ({
          body: { ...NOTEBOOK, ...(body as object), version: 4 },
        }),
      },
      'product-1',
    );
    await screen.findByDisplayValue('Cuaderno');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Elegir imagen: Imagen del producto' }),
    );
    await waitFor(() => expect(api.requestsTo('POST /files/')).toHaveLength(1));
    await screen.findByRole('button', { name: 'Quitar imagen: Imagen del producto' });
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('PATCH /products/product-1/')).toHaveLength(1));
    expect(api.requestsTo('PATCH /products/product-1/')[0]?.body).toMatchObject({
      image_url: IMAGE_PATH,
    });
  });

  it('crea una categoría sin salir del formulario y la deja elegida', async () => {
    const categories = [{ id: 'category-1', name: 'Papelería' }];
    const api = await renderForm(
      {
        'GET /categories/': () => ({ body: { count: categories.length, results: categories } }),
        'POST /categories/': ({ body }) => {
          const created = { id: 'category-9', version: 1, ...(body as { name: string }) };
          categories.push(created);
          return { status: 201, body: created };
        },
        'PATCH /products/product-1/': ({ body }) => ({
          body: { ...NOTEBOOK, ...(body as object), version: 4 },
        }),
      },
      'product-1',
      [...ALL_PERMISSIONS, CREATE_CATEGORY],
    );
    await screen.findByDisplayValue('Cuaderno');

    await fireEvent.press(screen.getByRole('button', { name: 'Nueva categoría' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Crear' }));
    expect(await screen.findAllByText('Este campo es obligatorio.')).toHaveLength(1);
    expect(api.requestsTo('POST /categories/')).toHaveLength(0);

    await fireEvent.changeText(screen.getAllByLabelText('Nombre (obligatorio)')[1], ' Escolar ');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear' }));

    await waitFor(() => expect(api.requestsTo('POST /categories/')).toHaveLength(1));
    expect(api.requestsTo('POST /categories/')[0]?.body).toEqual({ name: 'Escolar' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Crear' })).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.requestsTo('PATCH /products/product-1/')).toHaveLength(1));
    expect(api.requestsTo('PATCH /products/product-1/')[0]?.body).toMatchObject({
      category: 'category-9',
    });
  });

  it('si la API rechaza la categoría muestra el motivo junto al nombre', async () => {
    await renderForm(
      {
        'POST /categories/': () => ({
          status: 400,
          body: {
            code: 'datos_invalidos',
            message: 'Revisa los datos enviados.',
            fields: { name: ['Ya existe una categoría con ese nombre.'] },
          },
        }),
      },
      'product-1',
      [...ALL_PERMISSIONS, CREATE_CATEGORY],
    );
    await screen.findByDisplayValue('Cuaderno');

    await fireEvent.press(screen.getByRole('button', { name: 'Nueva categoría' }));
    await fireEvent.changeText(screen.getAllByLabelText('Nombre (obligatorio)')[1], 'Papelería');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear' }));

    expect(await screen.findByText('Ya existe una categoría con ese nombre.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Crear' })).toBeOnTheScreen();
  });

  it('sin permiso para crear categorías no ofrece crearla', async () => {
    await renderForm({}, 'product-1');
    await screen.findByDisplayValue('Cuaderno');

    expect(screen.queryByRole('button', { name: 'Nueva categoría' })).toBeNull();
  });

  it('permite agregar y quitar variantes, sin bajar del mínimo', async () => {
    await renderForm();
    await screen.findByRole('heading', { name: 'Nuevo producto' });
    expect(screen.queryByRole('button', { name: 'Quitar Presentación 1' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Agregar presentación' }));

    expect(screen.getByText('Presentación 2')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar Presentación 2' }));
    expect(screen.queryByText('Presentación 2')).toBeNull();
  });

  describe('un campo con permiso propio', () => {
    const CREATE_CUSTOMER = 'clientes.cliente.crear';
    const CONFIGURE_CREDIT = 'clientes.credito.configurar';

    async function renderCustomerForm(permissions: string[]) {
      const { store, api } = await createSignedInStore(permissions, {
        'POST /customers/': ({ body }) => ({
          status: 201,
          body: { ...(body as object), id: 'customer-1', version: 1 },
        }),
      });
      const found = findResource('customers', 'customers');
      if (!found) {
        throw new Error('El recurso de clientes no está registrado.');
      }
      await renderWithApp(
        <ResourceFormScreen basePath={found.basePath} config={found.resource} />,
        store,
      );
      await screen.findByRole('heading', { name: 'Nuevo cliente' });
      return api;
    }

    it('sin el permiso ni se muestra ni se envía', async () => {
      const api = await renderCustomerForm([CREATE_CUSTOMER]);

      expect(screen.queryByText('Puede comprar a crédito')).toBeNull();
      await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Rosa');
      await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

      await waitFor(() => expect(api.requestsTo('POST /customers/')).toHaveLength(1));
      expect(api.requestsTo('POST /customers/')[0]?.body).not.toHaveProperty('credit_enabled');
    });

    it('con el permiso se captura como cualquier otro', async () => {
      const api = await renderCustomerForm([CREATE_CUSTOMER, CONFIGURE_CREDIT]);

      await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Rosa');
      await fireEvent.press(screen.getByRole('switch', { name: 'Puede comprar a crédito' }));
      await fireEvent.changeText(screen.getByLabelText('Límite de crédito'), '1500');
      await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

      await waitFor(() => expect(api.requestsTo('POST /customers/')).toHaveLength(1));
      expect(api.requestsTo('POST /customers/')[0]?.body).toMatchObject({
        credit_enabled: true,
        credit_limit: '1500.00',
      });
    });
  });
});

describe('ResourceDetailScreen', () => {
  async function renderDetail(permissions: string[]) {
    const { store, api } = await createSignedInStore(permissions, {
      ...SHARED_ROUTES,
      'DELETE /products/product-1/': () => ({ status: 204 }),
    });
    const { resource, basePath } = productsResource();
    await renderWithApp(
      <ResourceDetailScreen basePath={basePath} config={resource} id="product-1" />,
      store,
    );
    return api;
  }

  it('muestra el registro en solo lectura, con los nombres de sus opciones', async () => {
    await renderDetail(['catalogo.producto.ver']);

    expect(await screen.findByRole('heading', { name: 'Cuaderno' })).toBeOnTheScreen();
    expect(await screen.findByText('Papelería')).toBeOnTheScreen();
    expect(await screen.findByText('Pieza')).toBeOnTheScreen();
    expect(screen.getByText('CUA')).toBeOnTheScreen();
    // El dinero con sus dos decimales y la ganancia sin ceros de relleno.
    expect(screen.getByText('$80.00')).toBeOnTheScreen();
    expect(screen.getByText('$116.00')).toBeOnTheScreen();
    expect(screen.getByText('45 %')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Inactivar' })).toBeNull();
    expect(screen.getByRole('img', { name: 'Imagen del producto' })).toBeOnTheScreen();
  });

  it('con permiso deja editar e inactivar, y al inactivar vuelve a la lista', async () => {
    const api = await renderDetail(ALL_PERMISSIONS);
    await screen.findByRole('heading', { name: 'Cuaderno' });

    await fireEvent.press(screen.getByRole('button', { name: 'Editar' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/product-1/edit');

    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar' }));
    const confirmButtons = screen.getAllByRole('button', { name: 'Inactivar' });
    await fireEvent.press(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => expect(api.requestsTo('DELETE /products/product-1/')).toHaveLength(1));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/catalog/products'));
  });
});

describe('productos en mosaicos', () => {
  it('cada producto es un mosaico con su nombre y su precio que abre su detalle', async () => {
    await renderList(ALL_PERMISSIONS, {}, { asTiles: true });

    const notebook = await screen.findByRole('button', { name: 'Cuaderno, $116.00' });
    // La marca va sobre el nombre y las presentaciones, debajo.
    expect(
      screen.getByRole('button', { name: 'Pluma, Bic, Azul · Roja, $8.50 a $9.00' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('Azul · Roja')).toBeOnTheScreen();
    expect(screen.getByText('Bic')).toBeOnTheScreen();
    await fireEvent.press(notebook);

    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/product-1');
  });

  it('con una selección, tocar el mosaico la avisa y el detalle pasa a su propio botón', async () => {
    const onSelect = jest.fn();
    const { store } = await createSignedInStore(ALL_PERMISSIONS, SHARED_ROUTES);
    const { resource, basePath } = productsResource();
    await renderWithApp(
      <ResourceListScreen
        basePath={basePath}
        config={resource}
        select={{ label: (row) => `Elegir ${resource.describe(row)}`, onSelect }}
      />,
      store,
    );

    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir Cuaderno' }));

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'product-1' }));
    expect(mockRouter.push).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Ver Cuaderno' }));

    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products/product-1');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('una selección puede contar: cada mosaico muestra la cuenta de su registro, y solo si la hay', async () => {
    const { store } = await createSignedInStore(ALL_PERMISSIONS, SHARED_ROUTES);
    const { resource, basePath } = productsResource();
    await renderWithApp(
      <ResourceListScreen
        basePath={basePath}
        config={resource}
        select={{
          label: (row) => `Elegir ${resource.describe(row)}`,
          onSelect: jest.fn(),
          badge: (row) => (row.id === 'product-1' ? '2' : undefined),
        }}
      />,
      store,
    );

    const notebook = await screen.findByRole('button', { name: 'Elegir Cuaderno' });
    expect(within(notebook).getByText('2')).toBeOnTheScreen();
    expect(screen.getAllByText('2')).toHaveLength(1);
  });

  it('sin cuenta en la selección, ningún mosaico la muestra', async () => {
    const { store } = await createSignedInStore(ALL_PERMISSIONS, SHARED_ROUTES);
    const { resource, basePath } = productsResource();
    await renderWithApp(
      <ResourceListScreen
        basePath={basePath}
        config={resource}
        select={{ label: (row) => `Elegir ${resource.describe(row)}`, onSelect: jest.fn() }}
      />,
      store,
    );

    await screen.findByRole('button', { name: 'Elegir Cuaderno' });
    expect(screen.queryByText('2')).toBeNull();
  });

  it('quien llama puede guardar lo que se ve: la búsqueda, el filtro y la página', async () => {
    const onChangeView = jest.fn();
    const { store, api } = await createSignedInStore(ALL_PERMISSIONS, SHARED_ROUTES);
    const { resource, basePath } = productsResource();
    await renderWithApp(
      <ResourceListScreen
        basePath={basePath}
        config={resource}
        onChangeView={onChangeView}
        view={{ search: 'plu', filter: 'category-1', page: 1 }}
      />,
      store,
    );

    await waitFor(() =>
      expect(api.requestsTo('GET /products/').at(-1)?.query).toMatchObject({
        search: 'plu',
        category: 'category-1',
      }),
    );
    expect(await screen.findByRole('checkbox', { name: 'Papelería' })).toBeChecked();
    await fireEvent.changeText(screen.getByDisplayValue('plu'), 'cua');

    expect(onChangeView).toHaveBeenCalledWith({ search: 'cua', filter: 'category-1', page: 1 });
  });

  it('el mosaico con foto la pide a la API; el que no tiene, dibuja su arte', async () => {
    await renderList(
      ALL_PERMISSIONS,
      {
        'GET /products/': () => ({
          body: { count: 2, results: [{ ...NOTEBOOK, image_url: IMAGE_PATH }, PEN] },
        }),
      },
      { asTiles: true },
    );
    await screen.findByRole('button', { name: 'Cuaderno, $116.00' });

    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.split(`${TEST_API_URL}${IMAGE_PATH}`)).toHaveLength(2);
  });

  it('filtra por categoría con sus fichas', async () => {
    const api = await renderList(ALL_PERMISSIONS, {}, { asTiles: true });
    await screen.findByRole('button', { name: 'Cuaderno, $116.00' });

    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Papelería' }));

    await waitFor(() =>
      expect(api.requestsTo('GET /products/').at(-1)?.query).toMatchObject({
        category: 'category-1',
        page: '1',
      }),
    );
    // Tocarla otra vez quita el filtro.
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Papelería' }));
    await waitFor(() =>
      expect(api.requestsTo('GET /products/').at(-1)?.query).not.toHaveProperty('category'),
    );
  });
});

describe('captura de un producto', () => {
  it('con el costo y la ganancia calcula el precio, y con el precio la ganancia', async () => {
    const api = await renderForm({
      'POST /products/': ({ body }) => ({
        status: 201,
        body: { ...(body as object), id: 'product-9', version: 1 },
      }),
    });
    await screen.findByRole('heading', { name: 'Nuevo producto' });

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Libreta');
    await fireEvent.changeText(screen.getByLabelText('Costo'), '10');
    await fireEvent.changeText(screen.getByLabelText('Ganancia'), '30');
    expect(await screen.findByDisplayValue('13')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText('Precio de venta (obligatorio)'), '15');
    expect(await screen.findByDisplayValue('50')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(api.requestsTo('POST /products/')).toHaveLength(1));
    expect(api.requestsTo('POST /products/')[0]?.body).toMatchObject({
      variants: [{ cost: '10.0000', price: '15.00', sku: null, name: null }],
    });
    expect(api.requestsTo('POST /products/')[0]?.body).not.toHaveProperty('variants.0.margin');
  });

  it('al editar muestra la ganancia que deja el precio', async () => {
    await renderForm({}, 'product-1');

    // Cuaderno: cuesta $80 y se vende en $116.
    expect(await screen.findByDisplayValue('45')).toBeOnTheScreen();
  });

  it('sugiere la categoría, la marca y las palabras de la presentación por el nombre', async () => {
    const api = await renderForm({
      'GET /products/suggest/': () => ({
        body: { category: 'category-1', brand: 'brand-1', presentations: ['Profesional', 'Raya'] },
      }),
    });
    await screen.findByRole('heading', { name: 'Nuevo producto' });

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Cuaderno Scribe');

    const useCategory = await screen.findByRole('button', {
      name: 'Usar la sugerida: Papelería',
    });
    expect(api.requestsTo('GET /products/suggest/').at(-1)?.query).toEqual({
      name: 'Cuaderno Scribe',
    });
    await fireEvent.press(useCategory);
    await fireEvent.press(screen.getByRole('button', { name: 'Usar la sugerida: Scribe' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Profesional' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Raya' }));

    expect(screen.getByDisplayValue('Profesional Raya')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Usar la sugerida: Papelería' })).toBeNull();
    // Con la categoría elegida, las sugerencias se piden para ella.
    await waitFor(() =>
      expect(api.requestsTo('GET /products/suggest/').at(-1)?.query).toEqual({
        name: 'Cuaderno Scribe',
        category: 'category-1',
      }),
    );
    // Tocar una palabra elegida la quita.
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Profesional' }));
    expect(screen.getByDisplayValue('Raya')).toBeOnTheScreen();
  });

  it('si el nombre suena a servicio, ofrece marcarlo como servicio', async () => {
    const api = await renderForm({
      'GET /products/suggest/': ({ query }) => ({
        body: {
          category: null,
          brand: null,
          presentations: [],
          is_service: query.name === 'CURP',
        },
      }),
    });
    await screen.findByRole('heading', { name: 'Nuevo producto' });

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'CURP');
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Parece que sí: Es un servicio' }),
    );

    expect(screen.getByRole('switch', { name: 'Es un servicio' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Parece que sí: Es un servicio' })).toBeNull();
    // Un producto como «Lápiz» no ofrece nada.
    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Lápiz');
    await waitFor(() =>
      expect(api.requestsTo('GET /products/suggest/').at(-1)?.query).toEqual({ name: 'Lápiz' }),
    );
    expect(screen.queryByRole('button', { name: /Parece que sí/ })).toBeNull();
  });

  it('con un nombre muy corto no pide sugerencias', async () => {
    const api = await renderForm();
    await screen.findByRole('heading', { name: 'Nuevo producto' });

    await fireEvent.changeText(screen.getByLabelText('Nombre (obligatorio)'), 'Cu');

    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(api.requestsTo('GET /products/suggest/')).toHaveLength(0);
  });
});
