import { useState } from 'react';
import type { LayoutChangeEvent, ViewStyle } from 'react-native';
import { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { cx } from '../internal/cx';
import { GAP_CLASS, PADDING_CLASS } from '../internal/spacing';
import { paletteColor } from '../theme/paletteColor';
import { useActiveTheme } from '../theme/ThemeProvider';
import type { NeonFrameProps } from './neon.types';
import { FRAME_ORBIT_MS, TUBE_WIDTH_PX } from './neon.types';
import { useNeonLoop } from './useNeonLoop';

type Edge = 'top' | 'right' | 'bottom' | 'left';

/** Largo del destello que recorre el tubo, en px. */
const GLINT_LENGTH_PX = 72;
const GLOW_RADIUS_PX = 16;
const GLOW_OPACITY = 0.55;

const EDGES: readonly Edge[] = ['top', 'right', 'bottom', 'left'];

// Cada destello vive pegado a su lado del marco y solo se desliza a lo largo de él.
const EDGE_STYLE: Record<Edge, ViewStyle> = {
  top: { position: 'absolute', top: 0, left: 0, width: GLINT_LENGTH_PX, height: TUBE_WIDTH_PX },
  right: { position: 'absolute', top: 0, right: 0, width: TUBE_WIDTH_PX, height: GLINT_LENGTH_PX },
  bottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: GLINT_LENGTH_PX,
    height: TUBE_WIDTH_PX,
  },
  left: { position: 'absolute', top: 0, left: 0, width: TUBE_WIDTH_PX, height: GLINT_LENGTH_PX },
};

interface FrameSize {
  width: number;
  height: number;
}

interface GlintProps {
  edge: Edge;
  progress: SharedValue<number>;
  size: FrameSize;
}

/**
 * Destello de un lado del marco. La vuelta completa se reparte entre los
 * cuatro lados según lo que mide cada uno: arriba, derecha, abajo e izquierda.
 */
function Glint({ edge, progress, size }: GlintProps) {
  const { width, height } = size;

  const animatedStyle = useAnimatedStyle(() => {
    const horizontal = edge === 'top' || edge === 'bottom';
    const length = horizontal ? width : height;
    const edgeStart = { top: 0, right: width, bottom: width + height, left: 2 * width + height }[
      edge
    ];
    const travelled = progress.get() * 2 * (width + height) - edgeStart;
    const visible = length > 0 && travelled >= 0 && travelled <= length;
    // Entra y sale completo por las esquinas: recorre su lado más su propio largo.
    const along = visible
      ? -GLINT_LENGTH_PX + (travelled / length) * (length + GLINT_LENGTH_PX)
      : 0;
    const forward = edge === 'top' || edge === 'right';
    const offset = forward ? along : length - GLINT_LENGTH_PX - along;

    return {
      opacity: visible ? 1 : 0,
      transform: horizontal ? [{ translateX: offset }] : [{ translateY: offset }],
    };
  });

  return (
    <Animated.View pointerEvents="none" style={[EDGE_STYLE[edge], animatedStyle]}>
      <View className="flex-1 rounded-full bg-neon-highlight" />
    </Animated.View>
  );
}

/**
 * Superficie con borde de neón: un tubo morado encendido por el que viaja un
 * destello. En Android el destello lo mueve Reanimated en el hilo de la
 * interfaz (solo traslaciones) y el resplandor es una sombra de color, que
 * Android dibuja desde la versión 9; en versiones anteriores queda el tubo sin
 * resplandor. La versión de web vive en `NeonFrame.web.tsx`.
 */
export function NeonFrame({
  children,
  padding = 'lg',
  gap = 'md',
  animated = true,
  testID,
}: NeonFrameProps) {
  const theme = useActiveTheme();
  const [size, setSize] = useState<FrameSize>({ width: 0, height: 0 });
  const isMeasured = size.width > 0 && size.height > 0;
  const progress = useNeonLoop(animated && isMeasured, FRAME_ORBIT_MS);

  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    setSize({ width: layout.width, height: layout.height });
  const glowStyle = {
    boxShadow: `0 0 ${GLOW_RADIUS_PX}px ${paletteColor(theme, 'neon-glow', GLOW_OPACITY)}`,
  };

  return (
    <View
      className="overflow-hidden rounded-2xl bg-neon/60 p-0.5"
      onLayout={animated ? measure : undefined}
      style={glowStyle}
      testID={testID}
    >
      {animated && isMeasured
        ? EDGES.map((edge) => <Glint edge={edge} key={edge} progress={progress} size={size} />)
        : null}
      <View className={cx('rounded-[22px] bg-surface', PADDING_CLASS[padding], GAP_CLASS[gap])}>
        {children}
      </View>
    </View>
  );
}
