import { hexToChannels } from './colorVariables';
import palette from './palette.json';
import type { ThemeName } from './theme.types';

export type PaletteToken = keyof (typeof palette)['dark'];

/**
 * Color de la paleta como texto `rgba(...)`, para los pocos estilos de Android
 * que no se pueden escribir con clases (resplandores y sombras de texto). Todo
 * lo demás usa las clases de Tailwind.
 */
export function paletteColor(theme: ThemeName, token: PaletteToken, opacity = 1): string {
  const channels = hexToChannels(palette[theme][token]).split(' ').join(', ');
  return `rgba(${channels}, ${opacity})`;
}
