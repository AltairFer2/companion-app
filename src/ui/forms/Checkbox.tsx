import { Pressable, View } from 'react-native';

import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { FOCUS_RING_CLASS, PRESS_TRANSITION_CLASS } from '../internal/interaction';
import { Text } from '../typography/Text';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  helpText?: string;
  error?: string;
  disabled?: boolean;
  testID?: string;
}

function boxClass(checked: boolean, invalid: boolean): string {
  if (checked) {
    return 'border-primary bg-primary';
  }
  return invalid ? 'border-danger bg-surface' : 'border-border-strong bg-surface';
}

/** Casilla de verificación, para opciones que se confirman al guardar un formulario. */
export function Checkbox({
  label,
  checked,
  onChange,
  helpText,
  error,
  disabled = false,
  testID,
}: CheckboxProps) {
  return (
    <Pressable
      accessibilityHint={error ?? helpText}
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      className={cx(
        'min-h-touch flex-row items-center gap-3 rounded',
        FOCUS_RING_CLASS,
        disabled && 'opacity-50',
      )}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      role="checkbox"
      testID={testID}
    >
      <View
        className={cx(
          'h-6 w-6 items-center justify-center rounded-sm border-2',
          PRESS_TRANSITION_CLASS,
          boxClass(checked, Boolean(error)),
        )}
      >
        {checked ? <Icon name="check" size="sm" tone="inverse" /> : null}
      </View>
      <View className="shrink">
        <Text>{label}</Text>
        {error ? (
          <Text live="assertive" size="sm" tone="danger">
            {error}
          </Text>
        ) : null}
        {helpText && !error ? (
          <Text size="sm" tone="muted">
            {helpText}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
