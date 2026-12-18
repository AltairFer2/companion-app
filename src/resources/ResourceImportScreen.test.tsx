/**
 * La importación desde un archivo, probada con la configuración real de
 * productos contra una API simulada: vale para cualquier recurso importable.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { DocumentPickerResult } from 'expo-document-picker';
import { getDocumentAsync } from 'expo-document-picker';

import type { ImportReport } from '@/core/api';
import type { FakeHandler, FakeRequest } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { ResourceImportScreen } from './ResourceImportScreen';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn() };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
  Slot: () => null,
  Redirect: () => null,
}));

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));

const mockPick = jest.mocked(getDocumentAsync);

const PERMISSIONS = ['catalogo.producto.ver', 'catalogo.producto.crear'];
const IMPORT_ROUTE = 'POST /products/import/';
const FILE_URI = 'file:///cache/productos.csv';
const SCREEN_TIMEOUT_MS = 5000;

function previewReport(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    available_fields: [
      { key: 'name', title: 'Nombre', is_required: true },
      { key: 'sku', title: 'SKU', is_required: false },
      { key: 'price', title: 'Precio de venta', is_required: true },
    ],
    columns: ['Descripción', 'Código', 'Precio Venta', 'Existencia'],
    mapping: { name: 'Descripción', sku: 'Código', price: 'Precio Venta' },
    rows: [
      { row: 2, action: 'created', title: 'Cuaderno', message: '' },
      { row: 3, action: 'updated', title: 'Lápiz', message: '' },
      { row: 4, action: 'failed', title: 'Goma', message: 'Precio de venta: no es un número.' },
    ],
    totals: { created: 1, updated: 1, failed: 1 },
    applied: false,
    ...overrides,
  };
}

/** Un dato del formulario que se envió, en Android o en web. */
function formValue(request: FakeRequest, name: string): unknown {
  const form = request.body as FormData & {
    getParts?: () => { fieldName: string; string?: string }[];
  };
  if (typeof form.get === 'function') {
    return form.get(name) ?? undefined;
  }
  return form.getParts?.().find((part) => part.fieldName === name)?.string;
}

function picked(): DocumentPickerResult {
  return {
    canceled: false,
    assets: [{ uri: FILE_URI, name: 'productos.csv', mimeType: 'text/csv', size: 120 }],
  } as DocumentPickerResult;
}

function productsResource() {
  const resolved = findResource('catalog', 'products');
  if (!resolved) {
    throw new Error('El recurso de productos no está registrado.');
  }
  return resolved;
}

async function renderImport(handler: FakeHandler) {
  const { store, api } = await createSignedInStore(PERMISSIONS, { [IMPORT_ROUTE]: handler });
  const { resource, basePath } = productsResource();
  await renderWithApp(<ResourceImportScreen basePath={basePath} config={resource} />, store);
  // La pantalla aparece cuando la sesión de prueba termina de cargar.
  await screen.findByText('Elegir archivo', undefined, { timeout: SCREEN_TIMEOUT_MS });
  return api;
}

async function chooseFile() {
  mockPick.mockResolvedValueOnce(picked());
  fireEvent.press(screen.getByRole('button', { name: 'Elegir archivo' }));
  await screen.findByText(/Al guardar: 1 nuevos/);
}

beforeEach(async () => {
  jest.clearAllMocks();
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('importar desde un archivo', () => {
  it('revisa el archivo sin guardar y muestra qué pasará con cada fila', async () => {
    const api = await renderImport(() => ({ body: previewReport() }));

    await chooseFile();

    const [request] = api.requestsTo(IMPORT_ROUTE);
    expect(formValue(request, 'confirm')).toBe('false');
    expect(formValue(request, 'mapping')).toBeUndefined();
    expect(mockPick).toHaveBeenCalledWith(
      expect.objectContaining({ type: expect.arrayContaining(['text/csv']) }),
    );
    expect(screen.getByText('Precio de venta: no es un número.')).toBeOnTheScreen();
    expect(screen.getByText('Ya existía')).toBeOnTheScreen();
    expect(screen.getByText('Nombre (obligatorio)')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Guardar 2 registros' })).toBeOnTheScreen();
  });

  it('al cambiar una columna vuelve a revisar con la elección', async () => {
    const api = await renderImport(() => ({ body: previewReport() }));
    await chooseFile();

    fireEvent.press(screen.getByRole('combobox', { name: 'SKU' }));
    fireEvent.press(await screen.findByText('Existencia'));

    await waitFor(() => expect(api.requestsTo(IMPORT_ROUTE)).toHaveLength(2));
    const mapping = JSON.parse(String(formValue(api.requestsTo(IMPORT_ROUTE)[1], 'mapping')));
    expect(mapping).toEqual({ name: 'Descripción', sku: 'Existencia', price: 'Precio Venta' });
  });

  it('guarda al confirmar y ofrece volver a la lista', async () => {
    const api = await renderImport((request) => ({
      body:
        formValue(request, 'confirm') === 'true'
          ? previewReport({ applied: true })
          : previewReport(),
    }));
    await chooseFile();

    fireEvent.press(screen.getByRole('button', { name: 'Guardar 2 registros' }));

    expect(await screen.findByText(/Listo: 1 nuevos y 1 actualizados/)).toBeOnTheScreen();
    const confirmed = api.requestsTo(IMPORT_ROUTE)[1];
    expect(formValue(confirmed, 'confirm')).toBe('true');
    expect(JSON.parse(String(formValue(confirmed, 'mapping')))).toEqual(previewReport().mapping);
    fireEvent.press(screen.getByRole('button', { name: 'Ver productos' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/catalog/products');
  });

  it('sin filas válidas no deja guardar', async () => {
    const report = previewReport({
      rows: [{ row: 2, action: 'failed', title: 'Goma', message: 'Nombre: obligatorio.' }],
      totals: { created: 0, updated: 0, failed: 1 },
    });
    await renderImport(() => ({ body: report }));
    mockPick.mockResolvedValueOnce(picked());

    fireEvent.press(screen.getByRole('button', { name: 'Elegir archivo' }));

    const button = await screen.findByRole('button', { name: 'No hay filas válidas para guardar' });
    expect(button).toBeDisabled();
  });

  it('explica por qué no se pudo leer el archivo', async () => {
    await renderImport(() => ({
      status: 422,
      body: { code: 'columnas_invalidas', message: 'Indica qué columna trae «Nombre».' },
    }));
    mockPick.mockResolvedValueOnce(picked());

    fireEvent.press(screen.getByRole('button', { name: 'Elegir archivo' }));

    expect(await screen.findByText('Indica qué columna trae «Nombre».')).toBeOnTheScreen();
  });
});
