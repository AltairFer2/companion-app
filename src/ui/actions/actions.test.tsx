import { fireEvent, render, screen } from '@testing-library/react-native';

import { Button } from './Button';
import { IconButton } from './IconButton';

describe('Button', () => {
  it('llama a onPress al presionarlo', async () => {
    const onPress = jest.fn();
    await render(<Button label="Guardar" onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each(['primary', 'secondary', 'danger', 'ghost'] as const)(
    'se dibuja en la variante %s',
    async (variant) => {
      await render(<Button label="Acción" onPress={jest.fn()} size="lg" variant={variant} />);

      expect(screen.getByRole('button', { name: 'Acción' })).toBeEnabled();
    },
  );

  it('deshabilitado no responde y lo anuncia', async () => {
    const onPress = jest.fn();
    await render(<Button disabled label="Guardar" onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Guardar' });
    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
    expect(button).toBeDisabled();
    expect(button).not.toBeBusy();
  });

  it('cargando se bloquea y se anuncia como ocupado', async () => {
    const onPress = jest.fn();
    await render(<Button icon="content-save" label="Guardar" loading onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Guardar' });
    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
    expect(button).toBeDisabled();
    expect(button).toBeBusy();
  });

  it('usa el nombre accesible y la pista cuando se pasan', async () => {
    await render(
      <Button
        accessibilityHint="Abre la ventana de cobro"
        accessibilityLabel="Cobrar venta"
        label="Cobrar"
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Cobrar venta' })).toBeOnTheScreen();
    expect(screen.getByHintText('Abre la ventana de cobro')).toBeOnTheScreen();
  });
});

describe('IconButton', () => {
  it('se nombra con su etiqueta accesible y responde al presionarlo', async () => {
    const onPress = jest.fn();
    await render(
      <IconButton accessibilityLabel="Editar producto" icon="pencil" onPress={onPress} />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Editar producto' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('deshabilitado o cargando no responde', async () => {
    const onPress = jest.fn();
    await render(
      <>
        <IconButton accessibilityLabel="Editar" disabled icon="pencil" onPress={onPress} />
        <IconButton
          accessibilityLabel="Sincronizar"
          icon="sync"
          loading
          onPress={onPress}
          size="sm"
        />
      </>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Editar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Sincronizar' }));

    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sincronizar' })).toBeBusy();
  });
});
