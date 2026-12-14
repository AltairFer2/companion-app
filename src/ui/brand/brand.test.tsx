import { fireEvent, render, screen } from '@testing-library/react-native';

import { BrandLogo } from './BrandLogo';
import { GoogleButton } from './GoogleButton';

describe('BrandLogo', () => {
  it('completo muestra el nombre de la app en sus dos partes', async () => {
    await render(<BrandLogo />);

    expect(screen.getByLabelText('Companion Mitsu')).toBeOnTheScreen();
    expect(screen.getByText('Mitsu')).toBeOnTheScreen();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('con headingLevel hace de título de la pantalla', async () => {
    await render(<BrandLogo headingLevel={1} size="lg" />);

    expect(screen.getByRole('heading', { name: 'Companion Mitsu' })).toBeOnTheScreen();
  });

  it('solo el isotipo es una imagen con el nombre de la app', async () => {
    await render(<BrandLogo variant="mark" />);

    expect(screen.getByRole('img', { name: 'Companion Mitsu' })).toBeOnTheScreen();
    expect(screen.queryByText('Mitsu')).toBeNull();
  });

  it.each(['sm', 'md', 'lg', 'xl'] as const)('se dibuja en tamaño %s', async (size) => {
    await render(<BrandLogo size={size} testID="logo" />);

    expect(screen.getByTestId('logo')).toBeOnTheScreen();
  });
});

describe('GoogleButton', () => {
  it('es un botón con su texto y avisa al presionarlo', async () => {
    const onPress = jest.fn();
    await render(<GoogleButton label="Continuar con Google" onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Continuar con Google' }));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Continuar con Google')).toBeOnTheScreen();
  });

  it('mientras carga se bloquea y lo anuncia', async () => {
    const onPress = jest.fn();
    await render(<GoogleButton label="Continuar con Google" loading onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Continuar con Google' });

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
    expect(button).toBeBusy();
    expect(button).toBeDisabled();
  });

  it('deshabilitado no responde', async () => {
    const onPress = jest.fn();
    await render(<GoogleButton disabled label="Continuar con Google" onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Continuar con Google' }));

    expect(onPress).not.toHaveBeenCalled();
  });
});
