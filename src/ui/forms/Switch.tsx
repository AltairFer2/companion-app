import { Pressable, View } from 'react-native';

import { cx } from '../internal/cx';
import { FOCUS_RING_CLASS, PRESS_TRANSITION_CLASS } from '../internal/interaction';
import { Text } from '../typography/Text';

export interface SwitchProps {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  helpText?: string;
  disabled?: boolean;
  testID?: string;
}

/** Interruptor de encendido y apagado, para ajustes que aplican de inmediato. */
export function Switch({
  label,
  value,
  onValueChange,
  helpText,
  disabled = false,
  testID,
}: SwitchProps) {
  return (
    <Pressable
      accessibilityHint={helpText}
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      className={cx(
        'min-h-touch flex-row items-center gap-3 rounded',
        FOCUS_RING_CLASS,
        disabled && 'opacity-50',
      )}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      role="switch"
      testID={testID}
    >
      <View
        className={cx(
          'h-8 w-12 items-start justify-center rounded-full p-1',
          PRESS_TRANSITION_CLASS,
          value ? 'bg-primary web:shadow-neon-sm' : 'bg-border-strong',
        )}
      >
        {/* El botón se desliza con una traslación para que el cambio se pueda animar. */}
        <View
          className={cx(
            'h-6 w-6 rounded-full bg-text-inverse',
            PRESS_TRANSITION_CLASS,
            value ? 'translate-x-4' : 'translate-x-0',
          )}
        />
      </View>
      <View className="shrink">
        <Text>{label}</Text>
        {helpText ? (
          <Text size="sm" tone="muted">
            {helpText}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
