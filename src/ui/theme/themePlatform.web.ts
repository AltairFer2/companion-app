import type { ThemeName, ThemePlatform } from './theme.types';
import { isThemeName, THEME_STORAGE_KEY } from './theme.types';

/** Clase que `global.css` usa para desvanecer los colores durante el cambio. */
const TRANSITION_CLASS = 'theme-transition';
/** Un poco más que los 200 ms de la transición, para no cortarla. */
const TRANSITION_CLEANUP_MS = 260;

let transitionTimer: ReturnType<typeof setTimeout> | undefined;

function readStored(): ThemeName | null {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeName(stored) ? stored : null;
  } catch {
    // El navegador puede negar el almacenamiento (modo privado, políticas): se usa el tema de fábrica.
    return null;
  }
}

function store(theme: ThemeName): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Sin almacenamiento el tema sigue funcionando en esta visita; solo no se recuerda.
  }
}

function apply(theme: ThemeName, { animate }: { animate: boolean }): void {
  const root = document.documentElement;
  if (animate) {
    root.classList.add(TRANSITION_CLASS);
    clearTimeout(transitionTimer);
    transitionTimer = setTimeout(
      () => root.classList.remove(TRANSITION_CLASS),
      TRANSITION_CLEANUP_MS,
    );
  }
  // Las variables de color de `tailwind.config.js` cuelgan de estas dos clases.
  root.classList.toggle('light', theme === 'light');
  root.classList.toggle('dark', theme === 'dark');
}

/**
 * Web y escritorio: el tema es una clase en `<html>`, para que también alcance
 * a las ventanas modales (que se dibujan fuera del árbol de la app), y la
 * elección se recuerda en `localStorage`.
 */
export const themePlatform: ThemePlatform = { readStored, store, apply };
