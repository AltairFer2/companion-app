import type { ReactNode } from 'react';
import { Text as NativeText } from 'react-native';

import { cx } from '../internal/cx';

export type TextSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type TextWeight = 'regular' | 'medium' | 'semibold' | 'bold';
export type TextTone =
  | 'default'
  | 'muted'
  | 'inverse'
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  /** Blanco fijo en los dos temas: texto sobre fotos, portadas y fondos de la marca. */
  | 'onMedia';
export type TextAlign = 'left' | 'center' | 'right';

export interface TextProps {
  children: ReactNode;
  size?: TextSize;
  weight?: TextWeight;
  tone?: TextTone;
  align?: TextAlign;
  /** Corta el texto con puntos suspensivos al pasar de este número de líneas. */
  numberOfLines?: number;
  /** Cifras de ancho fijo, para que importes y cantidades queden alineados. */
  tabular?: boolean;
  /**
   * El lector de pantalla anuncia el texto cuando aparece o cambia: `polite`
   * espera su turno y `assertive` interrumpe. Para errores y avisos.
   */
  live?: 'polite' | 'assertive';
  accessibilityLabel?: string;
  testID?: string;
}

const SIZE_CLASS: Record<TextSize, string> = {
  xs: 'text-xs',
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-lg',
  xl: 'text-xl',
};

const WEIGHT_CLASS: Record<TextWeight, string> = {
  regular: 'font-normal',
  medium: 'font-medium',
  semibold: 'font-semibold',
  bold: 'font-bold',
};

export const TEXT_TONE_CLASS: Record<TextTone, string> = {
  default: 'text-text',
  muted: 'text-text-muted',
  inverse: 'text-text-inverse',
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
  onMedia: 'text-white',
};

export const TEXT_ALIGN_CLASS: Record<TextAlign, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

const LIVE_ROLE = { polite: 'status', assertive: 'alert' } as const;

/** Texto de la app. Los módulos lo usan en lugar del `Text` de React Native. */
export function Text({
  children,
  size = 'md',
  weight = 'regular',
  tone = 'default',
  align = 'left',
  numberOfLines,
  tabular = false,
  live,
  accessibilityLabel,
  testID,
}: TextProps) {
  return (
    <NativeText
      accessibilityLabel={accessibilityLabel}
      accessibilityLiveRegion={live}
      className={cx(
        'font-sans',
        SIZE_CLASS[size],
        WEIGHT_CLASS[weight],
        TEXT_TONE_CLASS[tone],
        TEXT_ALIGN_CLASS[align],
        tabular && 'tabular-nums',
      )}
      numberOfLines={numberOfLines}
      role={live ? LIVE_ROLE[live] : undefined}
      testID={testID}
    >
      {children}
    </NativeText>
  );
}
