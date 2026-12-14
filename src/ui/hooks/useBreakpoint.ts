import { useWindowDimensions } from 'react-native';

import breakpoints from '../theme/breakpoints.json';

/** `compact` es teléfono; `expanded` es tableta y escritorio. */
export type Breakpoint = 'compact' | 'expanded';

/** Ancho mínimo, en px, del tamaño expandido. Es el mismo valor que usa Tailwind en `expanded:`. */
export const EXPANDED_MIN_WIDTH: number = breakpoints.expanded;

/** Tamaño actual de la ventana. Cambia al girar el dispositivo o redimensionar el navegador. */
export function useBreakpoint(): Breakpoint {
  const { width } = useWindowDimensions();
  return width >= EXPANDED_MIN_WIDTH ? 'expanded' : 'compact';
}
