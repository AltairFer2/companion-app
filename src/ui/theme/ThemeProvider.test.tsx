import { fireEvent, render, screen } from '@testing-library/react-native';

import { Text } from '../typography/Text';
import type { ThemeName } from './theme.types';
import { themePlatform } from './themePlatform';
import { ThemeProvider, useTheme } from './ThemeProvider';
import { ThemeToggle } from './ThemeToggle';

function CurrentTheme() {
  const { theme } = useTheme();
  return <Text>{`tema: ${theme}`}</Text>;
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ThemeProvider', () => {
  it('arranca en el tema oscuro', async () => {
    await render(
      <ThemeProvider>
        <CurrentTheme />
      </ThemeProvider>,
    );

    expect(screen.getByText('tema: dark')).toBeOnTheScreen();
  });

  it('usa el tema recordado por la plataforma', async () => {
    jest.spyOn(themePlatform, 'readStored').mockReturnValue('light');

    await render(
      <ThemeProvider>
        <CurrentTheme />
      </ThemeProvider>,
    );

    expect(screen.getByText('tema: light')).toBeOnTheScreen();
  });

  it('el tema inicial le gana al recordado', async () => {
    jest.spyOn(themePlatform, 'readStored').mockReturnValue('light');

    await render(
      <ThemeProvider initialTheme="dark">
        <CurrentTheme />
      </ThemeProvider>,
    );

    expect(screen.getByText('tema: dark')).toBeOnTheScreen();
  });

  it('adopta el tema inicial cuando llega después, sin avisar de un cambio', async () => {
    const onThemeChange = jest.fn();
    const tree = (initialTheme?: ThemeName) => (
      <ThemeProvider initialTheme={initialTheme} onThemeChange={onThemeChange}>
        <CurrentTheme />
      </ThemeProvider>
    );
    const { rerender } = await render(tree());
    expect(screen.getByText('tema: dark')).toBeOnTheScreen();

    await rerender(tree('light'));

    expect(screen.getByText('tema: light')).toBeOnTheScreen();
    expect(onThemeChange).not.toHaveBeenCalled();
  });

  it('aplica y guarda el tema en la plataforma; solo anima los cambios', async () => {
    const apply = jest.spyOn(themePlatform, 'apply');
    const store = jest.spyOn(themePlatform, 'store');
    await render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    expect(apply).toHaveBeenLastCalledWith('dark', { animate: false });
    expect(store).toHaveBeenLastCalledWith('dark');

    await fireEvent.press(screen.getByRole('button', { name: 'Cambiar al tema claro' }));

    expect(apply).toHaveBeenLastCalledWith('light', { animate: true });
    expect(store).toHaveBeenLastCalledWith('light');
  });

  it('useTheme fuera del proveedor explica qué falta', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(render(<CurrentTheme />)).rejects.toThrow(
      'useTheme debe usarse dentro de <ThemeProvider>.',
    );
  });
});

describe('ThemeToggle', () => {
  it('como botón alterna el tema y avisa del cambio', async () => {
    const onThemeChange = jest.fn();
    await render(
      <ThemeProvider onThemeChange={onThemeChange}>
        <ThemeToggle />
        <CurrentTheme />
      </ThemeProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Cambiar al tema claro' }));

    expect(screen.getByText('tema: light')).toBeOnTheScreen();
    expect(onThemeChange).toHaveBeenCalledWith('light');

    await fireEvent.press(screen.getByRole('button', { name: 'Cambiar al tema oscuro' }));

    expect(screen.getByText('tema: dark')).toBeOnTheScreen();
    expect(onThemeChange).toHaveBeenLastCalledWith('dark');
  });

  it('como opciones muestra los dos temas y marca el actual', async () => {
    const onThemeChange = jest.fn();
    await render(
      <ThemeProvider onThemeChange={onThemeChange}>
        <ThemeToggle variant="segmented" />
        <CurrentTheme />
      </ThemeProvider>,
    );
    expect(screen.getByRole('radio', { name: 'Oscuro' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Claro' })).not.toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: 'Claro' }));

    expect(screen.getByText('tema: light')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Claro' })).toBeChecked();
    expect(onThemeChange).toHaveBeenCalledTimes(1);
  });

  it('elegir el tema que ya está puesto no avisa de ningún cambio', async () => {
    const onThemeChange = jest.fn();
    await render(
      <ThemeProvider onThemeChange={onThemeChange}>
        <ThemeToggle variant="segmented" />
      </ThemeProvider>,
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Oscuro' }));

    expect(onThemeChange).not.toHaveBeenCalled();
  });
});

describe('tema en Android', () => {
  it('no recuerda el tema entre sesiones ni toca nada fuera de la app', () => {
    expect(themePlatform.readStored()).toBeNull();
    expect(() => themePlatform.store('light')).not.toThrow();
    expect(() => themePlatform.apply('light', { animate: true })).not.toThrow();
  });
});
