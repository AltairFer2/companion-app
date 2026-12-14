import { render, screen } from '@testing-library/react-native';

import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH, setWindowWidth } from '../testing/window';
import { Text } from '../typography/Text';
import type { AuthHighlight } from './AuthLayout';
import { AuthLayout } from './AuthLayout';

const HIGHLIGHTS: AuthHighlight[] = [
  { icon: 'wifi-off', label: 'Vende sin internet' },
  { icon: 'monitor-cellphone', label: 'En teléfono y computadora' },
];

function renderLayout() {
  return render(
    <AuthLayout
      actions={<Text>Tema</Text>}
      footnote="No se guarda ninguna contraseña."
      highlights={HIGHLIGHTS}
      tagline="Inventario y punto de venta"
    >
      <Text>Tarjeta de acceso</Text>
    </AuthLayout>,
  );
}

describe.each([
  ['expandido', EXPANDED_TEST_WIDTH],
  ['compacto', COMPACT_TEST_WIDTH],
])('AuthLayout en %s', (_name, width) => {
  beforeEach(async () => {
    await setWindowWidth(width);
  });

  it('el logotipo es el único título de la pantalla', async () => {
    await renderLayout();

    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Companion Mitsu' })).toBeOnTheScreen();
  });

  it('muestra la frase de marca, la tarjeta, la nota y los controles', async () => {
    await renderLayout();

    expect(screen.getByText('Inventario y punto de venta')).toBeOnTheScreen();
    expect(screen.getByText('Tarjeta de acceso')).toBeOnTheScreen();
    expect(screen.getByText('No se guarda ninguna contraseña.')).toBeOnTheScreen();
    expect(screen.getByText('Tema')).toBeOnTheScreen();
  });
});

describe('panel de marca de AuthLayout', () => {
  it('en expandido lista las ventajas', async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
    await renderLayout();

    for (const highlight of HIGHLIGHTS) {
      expect(screen.getByText(highlight.label)).toBeOnTheScreen();
    }
  });

  it('en compacto las omite para dejar la tarjeta a la vista', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderLayout();

    expect(screen.queryByText('Vende sin internet')).toBeNull();
  });
});
