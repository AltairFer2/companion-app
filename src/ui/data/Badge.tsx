import { Text as NativeText, View } from 'react-native';

import { cx } from '../internal/cx';
import type { Tone } from '../types';

export interface BadgeProps {
  label: string;
  tone?: Tone;
  testID?: string;
}

const CONTAINER_TONE_CLASS: Record<Tone, string> = {
  neutral: 'bg-surface-pressed',
  primary: 'bg-primary-soft',
  success: 'bg-success-soft',
  warning: 'bg-warning-soft',
  danger: 'bg-danger-soft',
  info: 'bg-info-soft',
};

// Sobre los fondos suaves se usa la variante `strong` del color para mantener el contraste.
const LABEL_TONE_CLASS: Record<Tone, string> = {
  neutral: 'text-text',
  primary: 'text-primary-strong',
  success: 'text-success-strong',
  warning: 'text-warning-strong',
  danger: 'text-danger-strong',
  info: 'text-info-strong',
};

/** Etiqueta corta de estado, como «Activo» o «Existencia baja». */
export function Badge({ label, tone = 'neutral', testID }: BadgeProps) {
  return (
    // La fila exterior evita que la etiqueta se estire cuando su contenedor es una columna.
    <View className="flex-row" testID={testID}>
      <View className={cx('rounded-full px-3 py-0.5', CONTAINER_TONE_CLASS[tone])}>
        <NativeText className={cx('font-sans text-xs font-semibold', LABEL_TONE_CLASS[tone])}>
          {label}
        </NativeText>
      </View>
    </View>
  );
}
