import type { ReactNode } from 'react';

import type { Space } from '../types';

export interface NeonFrameProps {
  children: ReactNode;
  padding?: Space;
  gap?: Space;
  /**
   * La luz recorre el tubo sin parar. Apágalo si la pantalla ya tiene otra
   * superficie de neón animada: una o dos por pantalla es el límite sano.
   */
  animated?: boolean;
  testID?: string;
}

export interface NeonDividerProps {
  /** La luz recorre la línea sin parar. */
  animated?: boolean;
  testID?: string;
}

/** Grosor del tubo, en px. Coincide con `p-0.5` y `h-0.5` del tema. */
export const TUBE_WIDTH_PX = 2;
/** Lo que tarda la luz en dar una vuelta completa al marco. */
export const FRAME_ORBIT_MS = 5000;
/** Lo que tarda la luz en recorrer la línea divisoria. */
export const DIVIDER_SWEEP_MS = 3200;
