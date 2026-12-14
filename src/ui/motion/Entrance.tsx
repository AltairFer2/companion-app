import Animated, { FadeIn, FadeInDown, FadeInLeft, ZoomIn } from 'react-native-reanimated';

import type { EntranceKind, EntranceProps } from './motion.types';
import { staggerDelayMs } from './motion.types';

const ENTRANCE_DURATION_MS = 220;

// Reanimated respeta por sí solo el ajuste del sistema «reducir movimiento»:
// con él activo, el contenido aparece sin animación.
const ENTERING = {
  rise: FadeInDown,
  pop: ZoomIn,
  slide: FadeInLeft,
  sheet: FadeInDown,
  fade: FadeIn,
} satisfies Record<EntranceKind, unknown>;

const GROW_STYLE = { flex: 1 } as const;

/**
 * Entrada suave de un bloque al aparecer en pantalla. En Android la anima
 * Reanimated, en el hilo de la interfaz; la versión de web vive en
 * `Entrance.web.tsx`.
 */
export function Entrance({
  children,
  kind = 'rise',
  order = 0,
  grow = false,
  testID,
}: EntranceProps) {
  return (
    <Animated.View
      entering={ENTERING[kind].duration(ENTRANCE_DURATION_MS).delay(staggerDelayMs(order))}
      style={grow ? GROW_STYLE : undefined}
      testID={testID}
    >
      {children}
    </Animated.View>
  );
}
