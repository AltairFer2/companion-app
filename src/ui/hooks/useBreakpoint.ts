import { useWindowDimensions } from 'react-native';

import breakpoints from '../theme/breakpoints.json';

/** `compact` es teléfono; `expanded` es tableta y escritorio. */
export type Breakpoint = 'compact' | 'expanded';

/** Ancho mínimo, en px, del tamaño expandido. Es el mismo valor que usa Tailwind en `expanded:`. */
export const EXPANDED_MIN_WIDTH: number = breakpoints.expanded;

/**
 * Ancho mínimo, en px, de la ventana para que quepa un panel junto al contenido:
 * el menú, el panel y dos mosaicos por renglón.
 */
export const ASIDE_MIN_WIDTH = 1024;

/** Tamaño actual de la ventana. Cambia al girar el dispositivo o redimensionar el navegador. */
export function useBreakpoint(): Breakpoint {
  const { width } = useWindowDimensions();
  return width >= EXPANDED_MIN_WIDTH ? 'expanded' : 'compact';
}

/** Si la ventana alcanza para el panel lateral de `Screen`. Si no, su contenido va en otro lado. */
export function useFitsAside(): boolean {
  return useWindowDimensions().width >= ASIDE_MIN_WIDTH;
}
