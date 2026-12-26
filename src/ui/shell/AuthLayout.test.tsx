import type { TestInstance } from 'test-renderer';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { tailwindTheme } from '../testing/tailwindTheme';
import { KEYBOARD_HEIGHT, showKeyboard } from '../testing/keyboard';
import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH, setWindowWidth } from '../testing/window';
import { Text } from '../typography/Text';
import type { AuthHighlight } from './AuthLayout';
import { AuthLayout } from './AuthLayout';

const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => mockInsets,
}));

/** Separación de los controles de la esquina respecto al área segura (`top-4`). */
const CORNER_GAP = 16;
/** Alto de la barra de estado de un teléfono, como el margen que entrega el sistema. */
const STATUS_BAR_INSET = 32;
/** Alto de la barra de navegación del sistema. */
const NAVIGATION_BAR_INSET = 48;

const HIGHLIGHTS: AuthHighlight[] = [
  { icon: 'wifi-off', label: 'Vende sin internet' },
  { icon: 'monitor-cellphone', label: 'En teléfono y computadora' },
];

function renderLayout(testID?: string) {
  return render(
    <AuthLayout
      actions={<Text>Tema</Text>}
      footnote="No se guarda ninguna contraseña."
      highlights={HIGHLIGHTS}
      tagline="Inventario y punto de venta"
      testID={testID}
    >
      <Text>Tarjeta de acceso</Text>
    </AuthLayout>,
  );
}

/** Clases de Tailwind de un elemento. Estas pruebas no convierten clases en estilos. */
function classesOf(node: TestInstance): string[] {
  return String(node.props.className ?? '').split(/\s+/);
}

/** Valor en px de una clase de espaciado como `top-4`, según el tema del proyecto. */
function spacingPx(utility: string): number {
  const step = utility.slice(utility.indexOf('-') + 1);
  return Number.parseInt(tailwindTheme.spacing[step], 10);
}

/** Estilo en línea: es donde las pantallas aplican el margen seguro. */
function inlineStyle(node: TestInstance) {
  return StyleSheet.flatten(node.props.style) ?? {};
}

/**
 * Distancia del borde superior de la pantalla al contenido de los controles de
 * la esquina. Un elemento absoluto se mide desde el borde de su contenedor sin
 * contar el padding de este; el contenedor, a su vez, queda debajo del padding
 * de sus ancestros. Cuenta también el `top` y el padding propios de la esquina,
 * para que el margen seguro aplicado dos veces no pase inadvertido.
 */
function cornerTopFromScreenEdge(): number {
  let corner: TestInstance | null = screen.getByText('Tema');
  while (corner && !classesOf(corner).includes('absolute')) {
    corner = corner.parent;
  }
  const topClass = corner && classesOf(corner).find((name) => name.startsWith('top-'));
  if (!corner || !topClass) {
    throw new Error('Los controles de la esquina no están posicionados en absoluto.');
  }
  const own = inlineStyle(corner);
  let top =
    (own.top === undefined ? spacingPx(topClass) : Number(own.top)) + Number(own.paddingTop ?? 0);
  for (let node = corner.parent?.parent ?? null; node; node = node.parent) {
    top += Number(inlineStyle(node).paddingTop ?? 0);
  }
  return top;
}

describe.each([
  ['expandido', EXPANDED_TEST_WIDTH],
  ['compacto', COMPACT_TEST_WIDTH],
])('AuthLayout en %s', (_name, width) => {
  beforeEach(async () => {
    mockInsets.top = 0;
    mockInsets.bottom = 0;
    await setWindowWidth(width);
  });

  it.each([
    ['sin margen, como en web', 0],
    ['bajo la barra de estado', STATUS_BAR_INSET],
  ])(
    'deja los controles de la esquina a su separación del área segura, %s',
    async (_case, inset) => {
      mockInsets.top = inset;
      await renderLayout();

      expect(cornerTopFromScreenEdge()).toBe(inset + CORNER_GAP);
    },
  );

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

  it('con el teclado abierto cede su alto, además del margen seguro de abajo', async () => {
    mockInsets.bottom = NAVIGATION_BAR_INSET;
    await renderLayout('auth');
    await showKeyboard();

    expect(screen.getByTestId('auth')).toHaveStyle({
      paddingBottom: NAVIGATION_BAR_INSET + KEYBOARD_HEIGHT,
    });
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
