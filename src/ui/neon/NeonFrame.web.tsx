import { useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { View } from 'react-native';

import { cx } from '../internal/cx';
import { GAP_CLASS, PADDING_CLASS } from '../internal/spacing';
import type { NeonFrameProps } from './neon.types';

/**
 * Superficie con borde de neón: un tubo morado encendido por el que viaja un
 * destello. En web el destello es un degradado cónico que gira detrás del
 * panel y solo asoma por el borde; girar una capa no repinta nada, así que no
 * cuesta rendimiento. Quien pidió menos movimiento ve el tubo encendido y
 * quieto. La versión de Android vive en `NeonFrame.tsx`.
 */
export function NeonFrame({
  children,
  padding = 'lg',
  gap = 'md',
  animated = true,
  testID,
}: NeonFrameProps) {
  // La capa que gira debe cubrir el marco en cualquier ángulo: mide su diagonal.
  const [orbitSize, setOrbitSize] = useState(0);
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    setOrbitSize(Math.ceil(Math.hypot(layout.width, layout.height)));

  return (
    <View className="rounded-2xl web:shadow-neon-tube" testID={testID}>
      <View
        className="overflow-hidden rounded-2xl bg-neon/60 p-0.5"
        onLayout={animated ? measure : undefined}
      >
        {animated && orbitSize > 0 ? (
          <View
            aria-hidden
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 web:bg-neon-orbit web:motion-safe:animate-neon-orbit web:motion-reduce:hidden"
            pointerEvents="none"
            style={{ width: orbitSize, height: orbitSize }}
          />
        ) : null}
        <View className={cx('rounded-[22px] bg-surface', PADDING_CLASS[padding], GAP_CLASS[gap])}>
          {children}
        </View>
      </View>
    </View>
  );
}
