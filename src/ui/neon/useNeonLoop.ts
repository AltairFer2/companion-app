import { useEffect } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import {
  cancelAnimation,
  Easing,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const REPEAT_FOREVER = -1;

/**
 * Avance de 0 a 1 que se repite sin fin mientras `active` sea verdadero. Corre
 * en el hilo de la interfaz, así que no ocupa a JavaScript. Con el ajuste del
 * sistema «reducir movimiento» se queda quieto en 0.
 */
export function useNeonLoop(active: boolean, durationMs: number): SharedValue<number> {
  const progress = useSharedValue(0);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!active || reducedMotion) {
      progress.set(0);
      return undefined;
    }
    progress.set(
      withRepeat(withTiming(1, { duration: durationMs, easing: Easing.linear }), REPEAT_FOREVER),
    );
    // Al desmontar no debe quedar una animación viva.
    return () => cancelAnimation(progress);
  }, [active, reducedMotion, durationMs, progress]);

  return progress;
}
