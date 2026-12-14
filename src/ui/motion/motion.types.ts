import type { ReactNode } from 'react';

/** `rise` sube un poco; `pop` crece desde el centro; `slide` entra desde la izquierda. */
export type EntranceKind = 'rise' | 'pop' | 'slide' | 'sheet' | 'fade';

export interface EntranceProps {
  children: ReactNode;
  kind?: EntranceKind;
  /**
   * Posición dentro de un grupo que entra en cascada: cada lugar retrasa la
   * entrada un instante. 0 entra de inmediato.
   */
  order?: number;
  /** Ocupa el espacio libre de su contenedor, como `Stack grow`. */
  grow?: boolean;
  testID?: string;
}

/** Retraso entre un elemento y el siguiente cuando entran en cascada. */
export const STAGGER_STEP_MS = 45;
/** La cascada no se alarga más allá de este lugar: los últimos entran juntos. */
export const MAX_STAGGER_ORDER = 8;

export function staggerDelayMs(order: number): number {
  return Math.min(Math.max(order, 0), MAX_STAGGER_ORDER) * STAGGER_STEP_MS;
}
