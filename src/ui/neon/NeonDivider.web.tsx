import { View } from 'react-native';

import type { NeonDividerProps } from './neon.types';

/**
 * Línea de neón con una luz que la recorre de lado a lado. En web la mueve
 * CSS; la versión de Android vive en `NeonDivider.tsx`.
 */
export function NeonDivider({ animated = true, testID }: NeonDividerProps) {
  return (
    <View
      className="h-0.5 self-stretch overflow-hidden rounded-full bg-neon/60 web:shadow-neon-sm"
      role="separator"
      testID={testID}
    >
      {animated ? (
        <View
          aria-hidden
          className="h-full w-1/5 web:bg-neon-sweep web:motion-safe:animate-neon-sweep web:motion-reduce:hidden"
        />
      ) : null}
    </View>
  );
}
