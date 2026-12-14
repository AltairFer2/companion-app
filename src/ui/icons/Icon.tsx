import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { cssInterop } from 'nativewind';
import type { ComponentProps } from 'react';

import type { TextTone } from '../typography/Text';

/** Nombres válidos de icono: los de Material Community Icons. */
export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export type IconSize = 'sm' | 'md' | 'lg' | 'xl';

export interface IconProps {
  name: IconName;
  size?: IconSize;
  tone?: TextTone;
  /** Si se pasa, el icono se anuncia como imagen con este texto. Sin él es decorativo. */
  accessibilityLabel?: string;
  testID?: string;
}

// El conjunto de iconos no entiende `className` por sí solo: hay que registrarlo.
cssInterop(MaterialCommunityIcons, { className: 'style' });

const SIZE_IN_PX: Record<IconSize, number> = {
  sm: 16,
  md: 20,
  lg: 24,
  xl: 40,
};

// La biblioteca pinta el icono con un color en línea (negro por omisión), que
// en web le gana a cualquier clase. El `!` de Tailwind marca la regla como
// importante para que el color del tema sea el que se aplique.
const TONE_CLASS: Record<TextTone, string> = {
  default: '!text-text',
  muted: '!text-text-muted',
  inverse: '!text-text-inverse',
  primary: '!text-primary',
  success: '!text-success',
  warning: '!text-warning',
  danger: '!text-danger',
  info: '!text-info',
  onMedia: '!text-white',
};

/** Icono del tema. Oculta la biblioteca de iconos al resto de la app. */
export function Icon({
  name,
  size = 'md',
  tone = 'default',
  accessibilityLabel,
  testID,
}: IconProps) {
  const isDecorative = !accessibilityLabel;

  return (
    <MaterialCommunityIcons
      accessibilityElementsHidden={isDecorative}
      accessibilityLabel={accessibilityLabel}
      accessible={!isDecorative}
      aria-hidden={isDecorative}
      className={TONE_CLASS[tone]}
      importantForAccessibility={isDecorative ? 'no' : 'yes'}
      name={name}
      role={isDecorative ? undefined : 'img'}
      size={SIZE_IN_PX[size]}
      testID={testID}
    />
  );
}
