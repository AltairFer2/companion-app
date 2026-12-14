import { View } from 'react-native';

import { cx } from '../internal/cx';
import type { EntranceKind, EntranceProps } from './motion.types';
import { staggerDelayMs } from './motion.types';

// `motion-safe` deja el contenido quieto para quien pidió menos movimiento.
const KIND_CLASS: Record<EntranceKind, string> = {
  rise: 'web:motion-safe:animate-enter',
  pop: 'web:motion-safe:animate-pop',
  slide: 'web:motion-safe:animate-slide-in',
  sheet: 'web:motion-safe:animate-sheet-up',
  fade: 'web:motion-safe:animate-fade-in',
};

/**
 * Entrada suave de un bloque al aparecer en pantalla. En web la anima CSS; la
 * versión de Android vive en `Entrance.tsx`.
 */
export function Entrance({
  children,
  kind = 'rise',
  order = 0,
  grow = false,
  testID,
}: EntranceProps) {
  const delayMs = staggerDelayMs(order);

  return (
    <View
      className={cx(KIND_CLASS[kind], grow && 'flex-1')}
      style={delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined}
      testID={testID}
    >
      {children}
    </View>
  );
}
