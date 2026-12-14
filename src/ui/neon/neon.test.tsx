import { act, render, screen } from '@testing-library/react-native';

import { Entrance } from '../motion/Entrance';
import { MAX_STAGGER_ORDER, STAGGER_STEP_MS, staggerDelayMs } from '../motion/motion.types';
import { paletteColor } from '../theme/paletteColor';
import { ThemeProvider } from '../theme/ThemeProvider';
import { Text } from '../typography/Text';
import { NeonDivider } from './NeonDivider';
import { NeonFrame } from './NeonFrame';
import { NeonText } from './NeonText';

const FRAME_LAYOUT = { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 200 } } };
/** Hijos del marco una vez medido: los cuatro destellos y el contenido. */
const FRAME_CHILDREN_WITH_GLINTS = 5;
const GLOW_OPACITY = 0.55;

describe('NeonFrame', () => {
  it('dibuja su contenido', async () => {
    await render(
      <NeonFrame testID="frame">
        <Text>Acceso</Text>
      </NeonFrame>,
    );

    expect(screen.getByText('Acceso')).toBeOnTheScreen();
  });

  it('enciende los destellos de sus cuatro lados cuando conoce su tamaño', async () => {
    await render(
      <NeonFrame testID="frame">
        <Text>Acceso</Text>
      </NeonFrame>,
    );
    const frame = screen.getByTestId('frame');
    expect(frame.children).toHaveLength(1);

    await act(async () => {
      frame.props.onLayout(FRAME_LAYOUT);
    });

    expect(screen.getByTestId('frame').children).toHaveLength(FRAME_CHILDREN_WITH_GLINTS);
  });

  it('sin animación queda el tubo encendido, sin destellos ni medición', async () => {
    await render(
      <NeonFrame animated={false} testID="frame">
        <Text>Acceso</Text>
      </NeonFrame>,
    );
    const frame = screen.getByTestId('frame');

    expect(frame.props.onLayout).toBeUndefined();
    expect(frame.children).toHaveLength(1);
  });

  it('el resplandor toma el color de neón del tema', async () => {
    await render(
      <ThemeProvider initialTheme="light">
        <NeonFrame testID="frame">
          <Text>Acceso</Text>
        </NeonFrame>
      </ThemeProvider>,
    );

    expect(screen.getByTestId('frame')).toHaveStyle({
      boxShadow: `0 0 16px ${paletteColor('light', 'neon-glow', GLOW_OPACITY)}`,
    });
  });

  it('se desmonta con la animación en marcha sin dejar errores', async () => {
    const view = await render(
      <NeonFrame testID="frame">
        <Text>Acceso</Text>
      </NeonFrame>,
    );
    await act(async () => {
      screen.getByTestId('frame').props.onLayout(FRAME_LAYOUT);
    });

    await view.unmount();

    expect(screen.queryByText('Acceso')).toBeNull();
  });
});

describe('NeonDivider', () => {
  it('es un separador y enciende su luz cuando conoce su ancho', async () => {
    await render(<NeonDivider testID="divider" />);
    const divider = screen.getByTestId('divider');
    expect(divider).toHaveProp('role', 'separator');
    expect(divider.children).toHaveLength(0);

    await act(async () => {
      divider.props.onLayout(FRAME_LAYOUT);
    });

    expect(screen.getByTestId('divider').children).toHaveLength(1);
  });

  it('sin animación es solo la línea', async () => {
    await render(<NeonDivider animated={false} testID="divider" />);

    expect(screen.getByTestId('divider').children).toHaveLength(0);
  });
});

describe('NeonText', () => {
  it('muestra su texto con el resplandor del tema', async () => {
    await render(<NeonText testID="sign">Abierto</NeonText>);

    expect(screen.getByText('Abierto')).toBeOnTheScreen();
    expect(screen.getByTestId('sign')).toHaveStyle({
      textShadowColor: paletteColor('dark', 'neon-glow', 0.85),
      textShadowRadius: 12,
    });
  });
});

describe('Entrance', () => {
  it.each(['rise', 'pop', 'slide', 'sheet', 'fade'] as const)(
    'con la entrada «%s» dibuja su contenido',
    async (kind) => {
      await render(
        <Entrance kind={kind} order={2} testID="entrance">
          <Text>Contenido</Text>
        </Entrance>,
      );

      expect(screen.getByText('Contenido')).toBeOnTheScreen();
    },
  );

  it('con grow ocupa el espacio libre', async () => {
    await render(
      <Entrance grow testID="entrance">
        <Text>Contenido</Text>
      </Entrance>,
    );

    expect(screen.getByTestId('entrance')).toHaveStyle({ flex: 1 });
  });

  it('la cascada retrasa cada lugar un paso y tiene tope', () => {
    expect(staggerDelayMs(0)).toBe(0);
    expect(staggerDelayMs(3)).toBe(3 * STAGGER_STEP_MS);
    expect(staggerDelayMs(50)).toBe(MAX_STAGGER_ORDER * STAGGER_STEP_MS);
    expect(staggerDelayMs(-1)).toBe(0);
  });
});
