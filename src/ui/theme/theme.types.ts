/** Temas de la app. El oscuro es el de fábrica. */
export type ThemeName = 'dark' | 'light';

export const DEFAULT_THEME: ThemeName = 'dark';

/**
 * Clave con la que la web recuerda el tema elegido. Es una preferencia visual:
 * aquí nunca se guardan tokens ni datos de la sesión. `public/index.html` lee la
 * misma clave para pintar el tema correcto antes de que cargue la app.
 */
export const THEME_STORAGE_KEY = 'companion_theme';

export function isThemeName(value: unknown): value is ThemeName {
  return value === 'dark' || value === 'light';
}

/** Lo que cambia entre web y Android al recordar y aplicar el tema. */
export interface ThemePlatform {
  /** Tema recordado en este equipo, si lo hay. */
  readStored(): ThemeName | null;
  store(theme: ThemeName): void;
  /**
   * Aplica el tema fuera del árbol de React. `animate` pide que el cambio se
   * desvanezca en lugar de saltar.
   */
  apply(theme: ThemeName, options: { animate: boolean }): void;
}
