import { Pressable } from 'react-native';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESS_SCALE_CLASS, PRESSABLE_CLASS } from '../internal/interaction';
import { Spinner } from '../internal/Spinner';
import type { TextSize } from '../typography/Text';
import { Text } from '../typography/Text';
import type { ButtonVariant } from './buttonStyles';
import { BUTTON_CONTENT_TONE, BUTTON_DISABLED_CLASS, BUTTON_VARIANT_CLASS } from './buttonStyles';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icono a la izquierda del texto. */
  icon?: IconName;
  /** Muestra un indicador de actividad y bloquea el botón mientras dura la operación. */
  loading?: boolean;
  disabled?: boolean;
  /** Sustituye al texto del botón para el lector de pantalla. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'min-h-touch-sm px-3',
  md: 'min-h-touch px-4',
  lg: 'min-h-touch-lg px-6',
};

const LABEL_SIZE: Record<ButtonSize, TextSize> = {
  sm: 'sm',
  md: 'md',
  lg: 'lg',
};

/** Botón con texto. Es el único botón de la app: los módulos no definen otro. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const isBlocked = disabled || loading;
  const contentTone = BUTTON_CONTENT_TONE[variant];

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isBlocked, busy: loading }}
      className={cx(
        'flex-row items-center justify-center gap-2 rounded-lg border',
        PRESSABLE_CLASS,
        SIZE_CLASS[size],
        BUTTON_VARIANT_CLASS[variant],
        isBlocked ? BUTTON_DISABLED_CLASS : PRESS_SCALE_CLASS,
      )}
      disabled={isBlocked}
      onPress={onPress}
      role="button"
      testID={testID}
    >
      {loading ? <Spinner tone={contentTone} /> : null}
      {icon && !loading ? <Icon name={icon} tone={contentTone} /> : null}
      <Text size={LABEL_SIZE[size]} tone={contentTone} weight="semibold">
        {label}
      </Text>
    </Pressable>
  );
}
