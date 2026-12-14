import type { ThemePlatform } from './theme.types';

/**
 * Android: el tema vive en memoria mientras la app está abierta (quien monta
 * `ThemeProvider` lo sincroniza con el perfil del servidor) y los colores
 * viajan por React con `vars()`, así que no hay nada que aplicar por fuera.
 * La versión de web vive en `themePlatform.web.ts`.
 */
export const themePlatform: ThemePlatform = {
  readStored: () => null,
  store: () => undefined,
  apply: () => undefined,
};
