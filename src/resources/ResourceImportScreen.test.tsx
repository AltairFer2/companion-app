/**
 * La importación desde un archivo, probada con la configuración real de
 * productos contra una API simulada: vale para cualquier recurso importable.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { DocumentPickerResult } from 'expo-document-picker';
import { getDocumentAsync } from 'expo-document-picker';

import type { ImportReport } from '@/core/api';
import type { FakeHandler, FakeRequest } from '@/core/testing';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { IMPORT_ROW_DIALOG_ID } from './ImportRowDialog';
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
const TEXT = { input: 'text' as const, editable: true, choices: [] };

function previewReport(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    available_fields: [
      { key: 'name', title: 'Nombre', is_required: true, ...TEXT },
      {
        key: 'kind',
        title: 'Producto o servicio',
        is_required: false,
        input: 'choice',
        editable: true,
        choices: [
          { value: 'producto', name: 'Producto' },
          { value: 'servicio', name: 'Servicio' },
        ],
      },
      { key: 'sku', title: 'SKU', is_required: false, ...TEXT },
      { key: 'price', title: 'Precio de venta', is_required: true, ...TEXT, input: 'decimal' },
      { key: 'quantity', title: 'Cantidad', is_required: false, ...TEXT, editable: false },
    ],
    columns: ['Descripción', 'Código', 'Precio Venta', 'Existencia'],
    mapping: { name: 'Descripción', sku: 'Código', price: 'Precio Venta' },
    missing_fields: [],
    rows: [
      { row: 2, action: 'created', title: 'Cuaderno', message: '', values: { name: 'Cuaderno' } },
      { row: 3, action: 'updated', title: 'Lápiz', message: '', values: { name: 'Lápiz' } },
      {
        row: 4,
        action: 'failed',
        title: 'Goma',
        message: 'Precio de venta: no es un número.',
        values: { name: 'Goma', kind: 'producto', price: 'diez' },
      },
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
      rows: [
        { row: 2, action: 'failed', title: 'Goma', message: 'Nombre: obligatorio.', values: {} },
      ],
      totals: { created: 0, updated: 0, failed: 1 },
    });
    await renderImport(() => ({ body: report }));
    mockPick.mockResolvedValueOnce(picked());

    fireEvent.press(screen.getByRole('button', { name: 'Elegir archivo' }));

    const button = await screen.findByRole('button', { name: 'No hay filas válidas para guardar' });
    expect(button).toBeDisabled();
  });

  it('si falta una columna obligatoria, la pide antes de revisar las filas', async () => {
    const api = await renderImport((request) => ({
      body: formValue(request, 'mapping')
        ? previewReport()
        : previewReport({
            mapping: { name: 'Descripción', sku: 'Código', price: null },
            missing_fields: ['price'],
            rows: [],
            totals: { created: 0, updated: 0, failed: 0 },
          }),
    }));
    mockPick.mockResolvedValueOnce(picked());

    fireEvent.press(screen.getByRole('button', { name: 'Elegir archivo' }));

    expect(
      await screen.findByText(/No encontramos la columna de «Precio de venta»/),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Guardar/ })).toBeNull();
    fireEvent.press(screen.getByRole('combobox', { name: 'Precio de venta (obligatorio)' }));
    fireEvent.press(await screen.findByText('Precio Venta'));

    expect(await screen.findByText(/Al guardar: 1 nuevos/)).toBeOnTheScreen();
    const mapping = JSON.parse(String(formValue(api.requestsTo(IMPORT_ROUTE)[1], 'mapping')));
    expect(mapping.price).toBe('Precio Venta');
  });

  it('corrige una fila y la vuelve a revisar antes de guardar', async () => {
    const api = await renderImport(() => ({ body: previewReport() }));
    await chooseFile();

    fireEvent.press(screen.getByRole('button', { name: 'Corregir la fila 4' }));
    const dialog = within(await screen.findByTestId(IMPORT_ROW_DIALOG_ID));
    expect(dialog.getByText('Fila 4: Goma')).toBeOnTheScreen();
    // Lo que no se corrige en la tabla, como la cantidad, no aparece.
    expect(dialog.queryByLabelText('Cantidad')).toBeNull();
    await fireEvent.changeText(dialog.getByLabelText('Precio de venta (obligatorio)'), '15');
    fireEvent.press(dialog.getByRole('button', { name: 'Aplicar' }));

    expect(await screen.findByText('Corregida')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Guardar/ })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Revisar 1 correcciones' }));

    await waitFor(() => expect(api.requestsTo(IMPORT_ROUTE)).toHaveLength(2));
    const sent = JSON.parse(String(formValue(api.requestsTo(IMPORT_ROUTE)[1], 'overrides')));
    expect(sent).toEqual({ '4': { price: '15.00' } });
    expect(await screen.findByRole('button', { name: 'Guardar 2 registros' })).toBeOnTheScreen();
    expect(screen.queryByText('Corregida')).toBeNull();
  });

  it('guarda con las correcciones de cada fila', async () => {
    const api = await renderImport((request) => ({
      body:
        formValue(request, 'confirm') === 'true'
          ? previewReport({ applied: true })
          : previewReport(),
    }));
    await chooseFile();
    fireEvent.press(screen.getByRole('button', { name: 'Corregir la fila 4' }));
    const dialog = within(await screen.findByTestId(IMPORT_ROW_DIALOG_ID));
    await fireEvent.changeText(dialog.getByLabelText('Precio de venta (obligatorio)'), '15');
    fireEvent.press(dialog.getByRole('button', { name: 'Aplicar' }));
    fireEvent.press(await screen.findByRole('button', { name: 'Revisar 1 correcciones' }));

    fireEvent.press(await screen.findByRole('button', { name: 'Guardar 2 registros' }));

    await screen.findByText(/Listo: 1 nuevos/);
    const confirmed = api.requestsTo(IMPORT_ROUTE)[2];
    expect(formValue(confirmed, 'confirm')).toBe('true');
    expect(JSON.parse(String(formValue(confirmed, 'overrides')))).toEqual({
      '4': { price: '15.00' },
    });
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
