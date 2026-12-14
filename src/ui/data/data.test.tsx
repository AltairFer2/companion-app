import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { tailwindTheme } from '../testing/tailwindTheme';
import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH, setWindowWidth } from '../testing/window';
import { Thumbnail } from '../media/Thumbnail';
import { ActionCard } from './ActionCard';
import { Badge } from './Badge';
import type { DataTableColumn, DataTablePagination } from './DataTable';
import { ACTIONS_CELL_PADDING_PX, DataTable, ROW_ACTION_SIZE_PX } from './DataTable';

interface Product {
  id: string;
  name: string;
  sku: string;
  price: number;
  notes: string | null;
}

const PRODUCTS: Product[] = [
  { id: '1', name: 'Cuaderno', sku: 'PAP-1', price: 42.5, notes: null },
  { id: '2', name: 'Martillo', sku: 'FER-1', price: 189, notes: 'Mango de madera' },
];

const COLUMNS: DataTableColumn<Product>[] = [
  { key: 'name', title: 'Producto' },
  { key: 'sku', title: 'SKU', width: 120, hideOnCompact: true },
  {
    key: 'price',
    title: 'Precio',
    align: 'right',
    render: (product) => `$${product.price.toFixed(2)}`,
  },
  { key: 'notes', title: 'Notas' },
  { key: 'status', title: 'Estado', render: () => <Badge label="Activo" tone="success" /> },
];

/** Las mismas columnas con una miniatura por delante, como en un catálogo con fotos. */
const COLUMNS_WITH_IMAGE: DataTableColumn<Product>[] = [
  {
    key: 'image',
    title: 'Imagen',
    width: 72,
    render: (product) => <Thumbnail accessibilityLabel={`Foto de ${product.name}`} size="sm" />,
  },
  ...COLUMNS,
];

const getRowKey = (product: Product) => product.id;

function pagination(overrides: Partial<DataTablePagination> = {}): DataTablePagination {
  return {
    page: 2,
    pageCount: 5,
    hasPrevious: true,
    hasNext: true,
    onPrevious: jest.fn(),
    onNext: jest.fn(),
    ...overrides,
  };
}

describe('Badge', () => {
  it('muestra su texto', async () => {
    await render(<Badge label="Existencia baja" tone="warning" />);

    expect(screen.getByText('Existencia baja')).toBeOnTheScreen();
  });
});

describe('ActionCard', () => {
  it('es un botón con su título y su descripción', async () => {
    const onPress = jest.fn();
    await render(
      <ActionCard
        description="Productos y categorías"
        icon="package-variant"
        onPress={onPress}
        title="Catálogo"
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Catálogo' }));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Productos y categorías')).toBeOnTheScreen();
  });

  it('acepta un nombre accesible distinto del título', async () => {
    await render(
      <ActionCard
        accessibilityLabel="Ir al catálogo"
        icon="package-variant"
        onPress={jest.fn()}
        title="Catálogo"
      />,
    );

    expect(screen.getByRole('button', { name: 'Ir al catálogo' })).toBeOnTheScreen();
  });
});

describe('DataTable en expandido', () => {
  beforeEach(async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
  });

  it('es una tabla con encabezados y una fila por registro', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={PRODUCTS}
        testID="table"
      />,
    );

    expect(screen.getByTestId('table')).toHaveProp('role', 'table');
    expect(screen.getByTestId('table')).toHaveProp('accessibilityLabel', 'Productos');
    expect(screen.getByText('Producto')).toBeOnTheScreen();
    expect(screen.getByText('SKU')).toBeOnTheScreen();
    expect(screen.getByText('Cuaderno')).toBeOnTheScreen();
    expect(screen.getByText('PAP-1')).toBeOnTheScreen();
    expect(screen.getByText('Martillo')).toBeOnTheScreen();
  });

  it('usa render cuando existe, la propiedad de la fila cuando no, y una raya para lo vacío', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={PRODUCTS}
      />,
    );

    expect(screen.getByText('$42.50')).toBeOnTheScreen();
    expect(screen.getByText('Mango de madera')).toBeOnTheScreen();
    expect(screen.getByText('—')).toBeOnTheScreen();
    expect(screen.getAllByText('Activo')).toHaveLength(PRODUCTS.length);
  });

  it('con onRowPress cada fila es un botón nombrado por su primera columna', async () => {
    const onRowPress = jest.fn();
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        onRowPress={onRowPress}
        rows={PRODUCTS}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Martillo' }));

    expect(onRowPress).toHaveBeenCalledWith(PRODUCTS[1]);
  });

  it('sin onRowPress las filas no son botones', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={PRODUCTS}
      />,
    );

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('permite nombrar las filas con getRowLabel', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        getRowLabel={(product) => `Abrir ${product.name}`}
        onRowPress={jest.fn()}
        rows={PRODUCTS}
      />,
    );

    expect(screen.getByRole('button', { name: 'Abrir Cuaderno' })).toBeOnTheScreen();
  });

  it('dibuja las acciones de cada fila sin disparar la fila', async () => {
    const onRowPress = jest.fn();
    const onEdit = jest.fn();
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowActions={(product) => [
          {
            key: 'edit',
            label: `Editar ${product.name}`,
            icon: 'pencil',
            onPress: () => onEdit(product),
          },
          {
            key: 'inactivate',
            label: `Inactivar ${product.name}`,
            icon: 'archive-arrow-down',
            onPress: jest.fn(),
            disabled: product.id === '2',
          },
        ]}
        getRowKey={getRowKey}
        onRowPress={onRowPress}
        rows={PRODUCTS}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Editar Cuaderno' }));

    expect(onEdit).toHaveBeenCalledWith(PRODUCTS[0]);
    expect(onRowPress).not.toHaveBeenCalled();
    expect(screen.getByText('Acciones')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Inactivar Martillo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Inactivar Cuaderno' })).toBeEnabled();
  });

  it('una acción de peligro sigue siendo un botón que responde', async () => {
    const onInactivate = jest.fn();
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowActions={(product) => [
          {
            key: 'inactivate',
            label: `Inactivar ${product.name}`,
            icon: 'archive-arrow-down',
            variant: 'danger',
            onPress: () => onInactivate(product),
          },
        ]}
        getRowKey={getRowKey}
        rows={PRODUCTS}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Inactivar Martillo' }));

    expect(onInactivate).toHaveBeenCalledWith(PRODUCTS[1]);
  });

  it('una columna de miniatura se dibuja y la fila se nombra por la primera de texto', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS_WITH_IMAGE}
        getRowKey={getRowKey}
        onRowPress={jest.fn()}
        rows={PRODUCTS}
      />,
    );

    expect(screen.getByText('Imagen')).toBeOnTheScreen();
    expect(screen.getByRole('img', { name: 'Foto de Cuaderno' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cuaderno' })).toBeOnTheScreen();
  });

  it('no muestra la columna de acciones si ninguna fila las tiene', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowActions={() => []}
        getRowKey={getRowKey}
        rows={PRODUCTS}
      />,
    );

    expect(screen.queryByText('Acciones')).toBeNull();
  });

  it('las medidas de la columna de acciones coinciden con el tema', () => {
    expect(tailwindTheme.spacing.touch).toBe(`${ROW_ACTION_SIZE_PX}px`);
    expect(Number.parseInt(tailwindTheme.spacing[2], 10) * 2).toBe(ACTIONS_CELL_PADDING_PX);
  });
});

describe('DataTable en compacto', () => {
  beforeEach(async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
  });

  it('es una lista de tarjetas con la primera columna como título', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={PRODUCTS}
        testID="table"
      />,
    );

    expect(screen.getByTestId('table')).not.toHaveProp('role', 'table');
    expect(screen.getByText('Cuaderno')).toBeOnTheScreen();
    // El título de la primera columna no se repite; los demás etiquetan cada dato.
    expect(screen.queryByText('Producto')).toBeNull();
    expect(screen.getAllByText('Precio')).toHaveLength(PRODUCTS.length);
    expect(screen.getByText('$189.00')).toBeOnTheScreen();
  });

  it('una miniatura en la primera columna va junto al título, sin su encabezado', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS_WITH_IMAGE}
        getRowKey={getRowKey}
        onRowPress={jest.fn()}
        rows={PRODUCTS}
      />,
    );

    expect(screen.getByRole('img', { name: 'Foto de Martillo' })).toBeOnTheScreen();
    expect(screen.queryByText('Imagen')).toBeNull();
    expect(screen.queryByText('Producto')).toBeNull();
    expect(screen.getByRole('button', { name: 'Martillo' })).toBeOnTheScreen();
  });

  it('omite las columnas marcadas con hideOnCompact', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={PRODUCTS}
      />,
    );

    expect(screen.queryByText('SKU')).toBeNull();
    expect(screen.queryByText('PAP-1')).toBeNull();
  });

  it('las tarjetas se pueden presionar y conservan sus acciones', async () => {
    const onRowPress = jest.fn();
    const onEdit = jest.fn();
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowActions={(product) => [
          { key: 'edit', label: `Editar ${product.name}`, icon: 'pencil', onPress: onEdit },
        ]}
        getRowKey={getRowKey}
        onRowPress={onRowPress}
        rows={PRODUCTS}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Cuaderno' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Editar Martillo' }));

    expect(onRowPress).toHaveBeenCalledTimes(1);
    expect(onRowPress).toHaveBeenCalledWith(PRODUCTS[0]);
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  ['expandido', EXPANDED_TEST_WIDTH],
  ['compacto', COMPACT_TEST_WIDTH],
])('DataTable en %s: estados y paginación', (_name, width) => {
  beforeEach(async () => {
    await setWindowWidth(width);
  });

  it('muestra el estado vacío con los textos por omisión', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={[]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'No hay registros' })).toBeOnTheScreen();
    expect(screen.getByText('Cuando haya registros aparecerán aquí.')).toBeOnTheScreen();
  });

  it('acepta textos propios para el estado vacío', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        emptyDescription="Prueba con otro nombre."
        emptyTitle="Ningún producto coincide"
        getRowKey={getRowKey}
        rows={[]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Ningún producto coincide' })).toBeOnTheScreen();
    expect(screen.getByText('Prueba con otro nombre.')).toBeOnTheScreen();
  });

  it('mientras carga sustituye las filas y bloquea la paginación', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        loading
        pagination={pagination()}
        rows={PRODUCTS}
      />,
    );

    expect(screen.getByText('Cargando…')).toBeOnTheScreen();
    expect(screen.queryByText('Cuaderno')).toBeNull();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('sin pagination no muestra los botones', async () => {
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={PRODUCTS}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Siguiente' })).toBeNull();
  });

  it('avisa al pedir la página anterior y la siguiente', async () => {
    const controls = pagination();
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        pagination={controls}
        rows={PRODUCTS}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Anterior' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));

    expect(screen.getByText('Página 2 de 5')).toBeOnTheScreen();
    expect(controls.onPrevious).toHaveBeenCalledTimes(1);
    expect(controls.onNext).toHaveBeenCalledTimes(1);
  });

  it('deshabilita los botones en los extremos y funciona sin total de páginas', async () => {
    const controls = pagination({
      page: 1,
      pageCount: undefined,
      hasPrevious: false,
      hasNext: false,
    });
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        pagination={controls}
        rows={PRODUCTS}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Anterior' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));

    expect(screen.getByText('Página 1')).toBeOnTheScreen();
    expect(controls.onPrevious).not.toHaveBeenCalled();
    expect(controls.onNext).not.toHaveBeenCalled();
  });
});

describe('DataTable al cambiar de tamaño', () => {
  it('pasa de tarjetas a tabla al ensanchar la ventana', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await render(
      <DataTable
        accessibilityLabel="Productos"
        columns={COLUMNS}
        getRowKey={getRowKey}
        rows={PRODUCTS}
        testID="table"
      />,
    );
    expect(screen.queryByText('SKU')).toBeNull();

    await setWindowWidth(EXPANDED_TEST_WIDTH);

    expect(within(screen.getByTestId('table')).getByText('SKU')).toBeOnTheScreen();
  });
});
