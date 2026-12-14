import { Pressable } from 'react-native';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESS_SCALE_CLASS, PRESSABLE_CLASS } from '../internal/interaction';
import { Spinner } from '../internal/Spinner';
import type { ButtonVariant } from './buttonStyles';
import { BUTTON_CONTENT_TONE, BUTTON_DISABLED_CLASS, BUTTON_VARIANT_CLASS } from './buttonStyles';

export type IconButtonSize = 'sm' | 'md' | 'lg';

export interface IconButtonProps {
  icon: IconName;
  /** Obligatorio: un botón sin texto necesita un nombre para el lector de pantalla. */
  accessibilityLabel: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: IconButtonSize;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
}

const SIZE_CLASS: Record<IconButtonSize, string> = {
  sm: 'h-touch-sm w-touch-sm',
  md: 'h-touch w-touch',
  lg: 'h-touch-lg w-touch-lg',
};

/** Botón que solo muestra un icono. */
export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  variant = 'ghost',
  size = 'md',
  loading = false,
  disabled = false,
  testID,
}: IconButtonProps) {
  const isBlocked = disabled || loading;
  const contentTone = BUTTON_CONTENT_TONE[variant];

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isBlocked, busy: loading }}
      className={cx(
        'items-center justify-center rounded-lg border',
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
      {loading ? (
        <Spinner tone={contentTone} />
      ) : (
        <Icon name={icon} size={size === 'sm' ? 'md' : 'lg'} tone={contentTone} />
      )}
    </Pressable>
  );
}
