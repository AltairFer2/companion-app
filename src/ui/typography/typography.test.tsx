import { render, screen } from '@testing-library/react-native';

import { Heading } from './Heading';
import { Text } from './Text';

describe('Text', () => {
  it('muestra su contenido', async () => {
    await render(<Text>Precio de venta</Text>);

    expect(screen.getByText('Precio de venta')).toBeOnTheScreen();
  });

  it('limita el número de líneas y acepta un nombre accesible', async () => {
    await render(
      <Text accessibilityLabel="Total: cien pesos" numberOfLines={1} testID="total">
        $100.00
      </Text>,
    );

    const text = screen.getByLabelText('Total: cien pesos');
    expect(text).toHaveProp('numberOfLines', 1);
    expect(screen.getByTestId('total')).toBe(text);
  });
});

describe('Heading', () => {
  it('se anuncia como encabezado', async () => {
    await render(<Heading level={1}>Productos</Heading>);

    expect(screen.getByRole('heading', { name: 'Productos' })).toBeOnTheScreen();
  });
});
