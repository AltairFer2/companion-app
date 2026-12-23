import tailwindConfig from '../../../tailwind.config.js';
import palette from '../theme/palette.json';
import type { ThemeName } from '../theme/theme.types';
import { DEFAULT_THEME } from '../theme/theme.types';

/** Las partes del tema que leen las pruebas, con la forma exacta que tienen. */
export interface TailwindTheme {
  screens: { expanded: string };
  spacing: Record<string, string>;
  maxWidth: Record<string, string>;
  fontSize: Record<string, [string, { lineHeight: string }]>;
}

/**
 * Tema de Tailwind tal como lo define `tailwind.config.js`. Solo para pruebas:
 * la app nunca importa la configuración de Tailwind, que es código de Node.
 *
 * El tipo de Tailwind admite funciones y formas alternativas en cada sección;
 * aquí se estrecha a la forma literal que usa este proyecto.
 */
export const tailwindTheme = tailwindConfig.theme as unknown as TailwindTheme;

export const THEME_NAMES: readonly ThemeName[] = ['dark', 'light'];

/**
 * Resuelve «primary», «primary.soft» o «background» al color hexadecimal que
 * tiene en un tema. Los colores viven en `palette.json`; Tailwind solo guarda
 * la variable CSS que apunta a ellos.
 */
export function themeColor(path: string, theme: ThemeName = DEFAULT_THEME): string {
  const colors: Record<string, string> = palette[theme];
  const color = colors[path.replace('.', '-')];
  if (!color) {
    throw new Error(`El tema «${theme}» no define el color «${path}».`);
  }
  return color;
}
