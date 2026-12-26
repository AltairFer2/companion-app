import { screen } from '@testing-library/react-native';

/**
 * El aviso breve que hay a la vista está pegado al borde de arriba. Se nota en
 * de qué lado deja libre la barra del sistema.
 */
export function expectToastOnTop(): void {
  const area = screen.getByTestId('toast-area');
  expect(area).toHaveStyle({ paddingTop: 0 });
  expect(area).not.toHaveStyle({ paddingBottom: 0 });
}
