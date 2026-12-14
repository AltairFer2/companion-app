import type { ReactNode } from 'react';
import { Platform, Text as NativeText } from 'react-native';

import { cx } from '../internal/cx';
import { paletteColor } from '../theme/paletteColor';
import { useActiveTheme } from '../theme/ThemeProvider';
import type { TextAlign } from '../typography/Text';
import { TEXT_ALIGN_CLASS } from '../typography/Text';

export type NeonTextSize = 'lg' | 'xl' | '2xl' | '3xl' | '4xl';

export interface NeonTextProps {
  children: ReactNode;
  size?: NeonTextSize;
  align?: TextAlign;
  numberOfLines?: number;
  testID?: string;
}

const SIZE_CLASS: Record<NeonTextSize, string> = {
  lg: 'text-lg',
  xl: 'text-xl',
  '2xl': 'text-2xl',
  '3xl': 'text-3xl',
  '4xl': 'text-4xl',
};

const NATIVE_GLOW_RADIUS_PX = 12;
const NATIVE_GLOW_OPACITY = 0.85;
const NO_OFFSET = { width: 0, height: 0 } as const;

/**
 * Texto que brilla como un letrero de neón. Es para una frase corta y
 * destacada por pantalla, no para párrafos.
 */
export function NeonText({
  children,
  size = '2xl',
  align = 'left',
  numberOfLines,
  testID,
}: NeonTextProps) {
  const theme = useActiveTheme();
  // En web el resplandor es la clase `text-glow`; Android lo pide como estilo.
  const nativeGlow =
    Platform.OS === 'web'
      ? undefined
      : {
          textShadowColor: paletteColor(theme, 'neon-glow', NATIVE_GLOW_OPACITY),
          textShadowOffset: NO_OFFSET,
          textShadowRadius: NATIVE_GLOW_RADIUS_PX,
        };

  return (
    <NativeText
      className={cx(
        'font-sans font-bold tracking-tight text-primary web:text-glow',
        SIZE_CLASS[size],
        TEXT_ALIGN_CLASS[align],
      )}
      numberOfLines={numberOfLines}
      style={nativeGlow}
      testID={testID}
    >
      {children}
    </NativeText>
  );
}
