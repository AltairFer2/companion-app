/**
 * Comprueba la mitad nativa de NativeWind: compila el CSS del proyecto como lo
 * hace Metro para Android y revisa que las clases de los componentes se
 * conviertan en los estilos del tema. Las demás pruebas no cargan estilos.
 */
import type { RenderResult } from '@testing-library/react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { StyleSheet } from 'react-native';
// Utilidades de prueba del motor de estilos de NativeWind (su dependencia directa).
import {
  INTERNAL_SET,
  native,
  registerCSS,
  setupAllComponents,
} from 'react-native-css-interop/test';

import { Button } from '../actions/Button';
import { Icon } from '../icons/Icon';
import { Tile } from '../data/Tile';
import { Columns } from '../layout/Columns';
import { NeonDivider } from '../neon/NeonDivider';
import { CameraScanner } from '../scanner/CameraScanner';
import { tailwindTheme as theme, THEME_NAMES, themeColor } from '../testing/tailwindTheme';
import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH } from '../testing/window';
import { Text } from '../typography/Text';
import { hexToChannels } from './colorVariables';
import { ThemeProvider } from './ThemeProvider';
import { ThemeToggle } from './ThemeToggle';

const PROJECT_ROOT = path.resolve(__dirname, '../../..');

/** CSS que genera Tailwind para Android con la configuración real del proyecto. */
function compileProjectCssForAndroid(): string {
  const tailwindCli = require.resolve('tailwindcss/lib/cli.js');
  return execFileSync(process.execPath, [tailwindCli, '--input', 'global.css'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, NATIVEWIND_OS: 'android' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/** NativeWind resuelve las variables de color del tema a `rgba(r, g, b, 1)`. */
const nativeColor = (hex: string) => `rgba(${hexToChannels(hex).split(' ').join(', ')}, 1)`;

const pixels = (value: string) => Number.parseInt(value, 10);

/** Alto de diseño del mosaico de catálogo: 144 px en teléfono y 160 px en pantalla grande. */
const TILE_HEIGHT_COMPACT = 144;
const TILE_HEIGHT_EXPANDED = 160;

/** Alto de diseño del recuadro de la cámara del lector de códigos. */
const CAMERA_HEIGHT = 240;

type Host = ReturnType<RenderResult['getByTestId']>;

/** El lector abierto, con el aviso y la línea del carrito que le pone la venta. */
const renderScanner = () =>
  render(
    <CameraScanner
      caption="Carrito (1) · $10.00"
      notice={{ tone: 'success', message: 'Se agregó Lápiz.' }}
      onClose={jest.fn()}
      onScan={jest.fn()}
      testID="camera"
      title="Escanear código"
      visible
    />,
  );

/** El recuadro negro donde se ve la cámara. */
const cameraBox = () => screen.getByTestId('camera').parent as Host;

/** El contenedor que acomoda la cámara y el resultado: sus hijos son las dos partes. */
const scannerLayout = () => cameraBox().parent?.parent as Host;

/** El primer contenedor, de adentro hacia afuera, que tiene ese estilo: sirve para la ventana. */
function closestStyle(from: Host, key: 'maxWidth'): unknown {
  for (let node: Host | null = from; node; node = node.parent) {
    const value: unknown = StyleSheet.flatten(node.props.style)?.[key];
    if (value !== undefined) {
      return value;
    }
  }
  return undefined;
}

describe('estilos nativos del tema', () => {
  let projectCss: string;

  beforeAll(() => {
    projectCss = compileProjectCssForAndroid();

    // NativeWind 4.2.7 registra `ImageBackground`, que React Native 0.88 marca
    // como obsoleto (nativewind/nativewind#1881). Es ruido conocido; cualquier
    // otra advertencia se sigue mostrando.
    const originalWarn = console.warn;
    jest.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      if (!String(args[0]).includes('ImageBackground is deprecated')) {
        originalWarn(...args);
      }
    });
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    // Las utilidades de NativeWind limpian los estilos antes de cada prueba.
    setupAllComponents();
    registerCSS(projectCss);
  });

  it('el botón primario toma su color y su alto táctil del tema', async () => {
    await render(<Button label="Cobrar" onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Cobrar' })).toHaveStyle({
      backgroundColor: nativeColor(themeColor('primary')),
      minHeight: pixels(theme.spacing.touch),
      flexDirection: 'row',
    });
  });

  it('el texto mide en px lo mismo que en web y usa la tipografía de Android', async () => {
    const [fontSize, { lineHeight }] = theme.fontSize.base;
    await render(<Text>Total</Text>);

    expect(screen.getByText('Total')).toHaveStyle({
      fontSize: pixels(fontSize),
      lineHeight: pixels(lineHeight),
      color: nativeColor(themeColor('text')),
      fontFamily: 'sans-serif',
    });
  });

  it('el icono toma el color del tema', async () => {
    await render(<Icon accessibilityLabel="Alerta" name="alert" tone="danger" />);

    expect(screen.getByRole('img', { name: 'Alerta' })).toHaveStyle({
      color: nativeColor(themeColor('danger')),
    });
  });

  it('sin proveedor, los colores son los del tema oscuro', async () => {
    await render(<Text>Total</Text>);

    expect(screen.getByText('Total')).toHaveStyle({
      color: nativeColor(themeColor('text', 'dark')),
    });
  });

  it.each(THEME_NAMES)('ThemeProvider entrega a Android los colores del tema %s', async (name) => {
    await render(
      <ThemeProvider initialTheme={name}>
        <Button label="Cobrar" onPress={jest.fn()} />
        <Text>Total</Text>
      </ThemeProvider>,
    );

    expect(screen.getByRole('button', { name: 'Cobrar' })).toHaveStyle({
      backgroundColor: nativeColor(themeColor('primary', name)),
    });
    expect(screen.getByText('Total')).toHaveStyle({ color: nativeColor(themeColor('text', name)) });
  });

  it('al cambiar de tema, lo ya dibujado cambia de color', async () => {
    await render(
      <ThemeProvider>
        <ThemeToggle />
        <Text>Total</Text>
      </ThemeProvider>,
    );
    expect(screen.getByText('Total')).toHaveStyle({
      color: nativeColor(themeColor('text', 'dark')),
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Cambiar al tema claro' }));

    expect(screen.getByText('Total')).toHaveStyle({
      color: nativeColor(themeColor('text', 'light')),
    });
  });

  it('las opacidades sobre un color del tema se conservan', async () => {
    await render(<NeonDivider animated={false} testID="divider" />);

    const { backgroundColor } = StyleSheet.flatten(screen.getByTestId('divider').props.style);
    const neonChannels = hexToChannels(themeColor('neon')).split(' ').join(', ');

    expect(backgroundColor).toMatch(new RegExp(`^rgba\\(${neonChannels}, 0\\.6\\d*\\)$`));
  });

  it('las animaciones de la web no llegan a Android', () => {
    // nativewind/nativewind#1875: en Android una animación de NativeWind sigue
    // corriendo después de desmontar. Por eso todas llevan el prefijo `web:`.
    expect(projectCss).not.toMatch(/animation(-name)?\s*:/);
    expect(projectCss).not.toContain('@keyframes');
  });

  it('el punto de quiebre «expanded» cambia el acomodo según el ancho de la ventana', async () => {
    native.vw[INTERNAL_SET](COMPACT_TEST_WIDTH);
    await render(
      <Columns testID="columns">
        <Text>Nombre</Text>
        <Text>Precio</Text>
      </Columns>,
    );
    expect(screen.getByTestId('columns')).toHaveStyle({ flexDirection: 'column' });

    await act(async () => {
      native.vw[INTERNAL_SET](EXPANDED_TEST_WIDTH);
    });

    expect(screen.getByTestId('columns')).toHaveStyle({ flexDirection: 'row' });
  });

  it('el mosaico de catálogo tiene alto fijo en teléfono y en pantalla grande', async () => {
    // Sin `h-36` en la escala, en Android el mosaico quedaba sin alto y algunos se
    // colapsaban hasta mostrar solo el precio.
    native.vw[INTERNAL_SET](COMPACT_TEST_WIDTH);
    await render(
      <Tile
        colorSeed="Cuadernos"
        icon="package-variant"
        onPress={jest.fn()}
        subtitle="$8.00"
        testID="tile"
        title="Lápiz"
      />,
    );
    expect(screen.getByTestId('tile')).toHaveStyle({ height: TILE_HEIGHT_COMPACT });

    await act(async () => {
      native.vw[INTERNAL_SET](EXPANDED_TEST_WIDTH);
    });

    expect(screen.getByTestId('tile')).toHaveStyle({ height: TILE_HEIGHT_EXPANDED });
  });

  it.each([
    ['teléfono', COMPACT_TEST_WIDTH],
    ['pantalla grande', EXPANDED_TEST_WIDTH],
  ])('el recuadro de la cámara del lector tiene alto en %s', async (_size, width) => {
    // Con una clase de alto que la escala no tenía, en Android el recuadro medía
    // cero: la cámara se encendía y la vista previa no se veía.
    native.vw[INTERNAL_SET](width);
    await renderScanner();

    expect(cameraBox()).toHaveStyle({ height: CAMERA_HEIGHT });
  });

  it('el lector apila la cámara y el resultado en teléfono y los pone lado a lado en pantalla ancha', async () => {
    // Una tableta acostada es ancha pero baja: apilados, el aviso, el carrito y
    // la ayuda quedaban ocultos bajo el pie de la ventana.
    native.vw[INTERNAL_SET](COMPACT_TEST_WIDTH);
    await renderScanner();
    expect(scannerLayout()).toHaveStyle({ flexDirection: 'column' });
    expect(scannerLayout().children).toHaveLength(2);

    await act(async () => {
      native.vw[INTERNAL_SET](EXPANDED_TEST_WIDTH);
    });

    expect(scannerLayout()).toHaveStyle({ flexDirection: 'row' });
    // Las dos partes se reparten el ancho: ninguna se queda sin él.
    for (const column of scannerLayout().children as Host[]) {
      expect(column).toHaveStyle({ flexGrow: 1 });
    }
    expect(cameraBox()).toHaveStyle({ height: CAMERA_HEIGHT });
    // La ventana se ensancha para que quepan las dos.
    expect(closestStyle(cameraBox(), 'maxWidth')).toBe(pixels(theme.maxWidth['modal-lg']));
  });

  it.each([
    ['teléfono', COMPACT_TEST_WIDTH],
    ['pantalla grande', EXPANDED_TEST_WIDTH],
  ])(
    'en pausa, «Escanear siguiente» es la acción principal del lector en %s',
    async (_size, width) => {
      native.vw[INTERNAL_SET](width);
      await renderScanner();

      await fireEvent(screen.getByTestId('camera'), 'barcodeScanned', { data: 'P000018' });

      const primary = { backgroundColor: nativeColor(themeColor('primary')) };
      expect(screen.getByRole('button', { name: 'Escanear siguiente' })).toHaveStyle({
        ...primary,
        minHeight: pixels(theme.spacing.touch),
      });
      // Mientras hay pausa, cerrar es la acción secundaria.
      expect(screen.getByRole('button', { name: 'Listo' })).not.toHaveStyle(primary);
      expect(cameraBox()).toHaveStyle({ height: CAMERA_HEIGHT });
    },
  );
});
