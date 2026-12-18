import { THEME_NAMES, themeColor } from '../testing/tailwindTheme';
import { colorVariables, hexToChannels } from './colorVariables';
import palette from './palette.json';
import tiles from './tiles.json';

/** Contraste mínimo de WCAG 2.1 AA para texto normal. */
const MIN_TEXT_CONTRAST = 4.5;
/** Contraste mínimo de WCAG 2.1 AA para bordes de controles e iconos. */
const MIN_UI_CONTRAST = 3;

function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
  const [red, green, blue] = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground: string, background: string): number {
  const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

const INTENTS = ['primary', 'danger', 'success', 'warning', 'info'];

describe.each(THEME_NAMES)('contraste del tema %s', (theme) => {
  it.each([
    ['text', 'surface'],
    ['text', 'background'],
    ['text', 'surface.muted'],
    ['text', 'surface.pressed'],
    ['text.muted', 'surface'],
    ['text.muted', 'background'],
    ['text.muted', 'surface.muted'],
    // Texto del botón primario y del de peligro.
    ['text.inverse', 'primary'],
    ['text.inverse', 'primary.strong'],
    ['text.inverse', 'danger'],
    ['text.inverse', 'danger.strong'],
    // Entrada activa del menú y opción elegida de una lista.
    ['primary', 'primary.soft'],
    // Texto de cada intención sobre la superficie y sobre el fondo.
    ...INTENTS.map((intent) => [intent, 'surface']),
    ...INTENTS.map((intent) => [intent, 'background']),
    // Iniciales del avatar y letrero de neón.
    ['primary.strong', 'primary.soft'],
    ['primary', 'background'],
    // Botón de Google.
    ['google.text', 'google.surface'],
    // Etiquetas (`Badge`): variante fuerte sobre su fondo suave.
    ...INTENTS.map((intent) => [`${intent}.strong`, `${intent}.soft`]),
    // Avisos (`Banner`): texto normal sobre el fondo suave.
    ...INTENTS.map((intent) => ['text', `${intent}.soft`]),
  ])('el texto %s sobre %s cumple AA', (foreground, background) => {
    const ratio = contrastRatio(themeColor(foreground, theme), themeColor(background, theme));

    expect(ratio).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it.each([
    // Borde de campos y botones secundarios.
    ['border.strong', 'surface'],
    ['border.strong', 'background'],
    // Borde e icono de cada aviso sobre su fondo suave.
    ...INTENTS.map((intent) => [intent, `${intent}.soft`]),
    // Tubo de neón sobre la superficie y sobre el fondo.
    ['neon', 'surface'],
    ['neon', 'background'],
    ['google.border', 'google.surface'],
  ])('el borde o icono %s sobre %s cumple el mínimo de controles', (foreground, background) => {
    const ratio = contrastRatio(themeColor(foreground, theme), themeColor(background, theme));

    expect(ratio).toBeGreaterThanOrEqual(MIN_UI_CONTRAST);
  });
});

describe('paleta', () => {
  it('los dos temas definen exactamente los mismos colores', () => {
    expect(Object.keys(palette.light)).toEqual(Object.keys(palette.dark));
  });

  it('todos los colores son hexadecimales de seis dígitos', () => {
    const colors = [...Object.values(palette.dark), ...Object.values(palette.light)];

    for (const color of colors) {
      expect(color).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('el tema oscuro es negro con morado neón', () => {
    const MAX_DARK_BACKGROUND_LUMINANCE = 0.01;

    expect(relativeLuminance(themeColor('background', 'dark'))).toBeLessThan(
      MAX_DARK_BACKGROUND_LUMINANCE,
    );
    expect(themeColor('neon', 'dark')).toBe('#A855F7');
  });
});

describe('colorVariables', () => {
  it('separa un color hexadecimal en sus canales', () => {
    expect(hexToChannels('#B57BFF')).toBe('181 123 255');
    expect(hexToChannels('#000000')).toBe('0 0 0');
  });

  it.each(THEME_NAMES)('entrega una variable CSS por cada color del tema %s', (theme) => {
    const variables = colorVariables(theme);

    expect(Object.keys(variables)).toHaveLength(Object.keys(palette[theme]).length);
    expect(variables['--color-primary']).toBe(hexToChannels(themeColor('primary', theme)));
    expect(variables['--color-surface-muted']).toBe(
      hexToChannels(themeColor('surface.muted', theme)),
    );
  });
});

describe('colores de los mosaicos', () => {
  it.each(Object.entries(tiles))('el texto blanco sobre el mosaico %s cumple AA', (_key, hex) => {
    expect(contrastRatio('#FFFFFF', hex)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });
});
