import { useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import type { NeonDividerProps } from './neon.types';
import { DIVIDER_SWEEP_MS, TUBE_WIDTH_PX } from './neon.types';
import { useNeonLoop } from './useNeonLoop';

/** Largo de la luz que recorre la línea, en px. */
const GLINT_LENGTH_PX = 64;

const GLINT_STYLE = {
  position: 'absolute',
  top: 0,
  left: 0,
  width: GLINT_LENGTH_PX,
  height: TUBE_WIDTH_PX,
} as const;

/**
 * Línea de neón con una luz que la recorre de lado a lado. En Android la mueve
 * Reanimated; la versión de web vive en `NeonDivider.web.tsx`.
 */
export function NeonDivider({ animated = true, testID }: NeonDividerProps) {
  const [width, setWidth] = useState(0);
  const progress = useNeonLoop(animated && width > 0, DIVIDER_SWEEP_MS);

  const glintStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -GLINT_LENGTH_PX + progress.get() * (width + GLINT_LENGTH_PX) }],
  }));
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setWidth(layout.width);

  return (
    <View
      className="h-0.5 self-stretch overflow-hidden rounded-full bg-neon/60"
      onLayout={animated ? measure : undefined}
      role="separator"
      testID={testID}
    >
      {animated && width > 0 ? (
        <Animated.View pointerEvents="none" style={[GLINT_STYLE, glintStyle]}>
          <View className="flex-1 rounded-full bg-neon-highlight" />
        </Animated.View>
      ) : null}
    </View>
  );
}
