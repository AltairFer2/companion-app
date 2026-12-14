import { Pressable, View } from 'react-native';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESSABLE_CLASS } from '../internal/interaction';
import { Text } from '../typography/Text';

export interface SegmentedOption<Value extends string = string> {
  value: Value;
  label: string;
  icon?: IconName;
}

export interface SegmentedControlProps<Value extends string = string> {
  /** Nombre del grupo para el lector de pantalla. No se dibuja: para una etiqueta visible, envuélvelo en `FormField`. */
  label: string;
  options: readonly SegmentedOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  /** Reparte el ancho disponible entre las opciones. Sin esto mide lo que su contenido. */
  fullWidth?: boolean;
  disabled?: boolean;
  testID?: string;
}

/**
 * Opciones excluyentes en una sola fila, para elegir entre dos o tres
 * alternativas a la vista (tema oscuro o claro, vista de lista o de mosaico).
 * Con más opciones, usa `Select`.
 */
export function SegmentedControl<Value extends string = string>({
  label,
  options,
  value,
  onChange,
  fullWidth = false,
  disabled = false,
  testID,
}: SegmentedControlProps<Value>) {
  return (
    <View
      accessibilityLabel={label}
      className={cx(
        'flex-row gap-1 rounded-full border border-border bg-surface-muted p-1',
        !fullWidth && 'self-start',
        disabled && 'opacity-50',
      )}
      role="radiogroup"
      testID={testID}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        const tone = isSelected ? 'inverse' : 'muted';
        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityState={{ checked: isSelected, disabled }}
            className={cx(
              'min-h-touch-sm flex-row items-center justify-center gap-2 rounded-full px-4',
              PRESSABLE_CLASS,
              fullWidth && 'flex-1',
              isSelected
                ? 'bg-primary web:shadow-neon-sm'
                : 'hover:bg-surface-pressed active:bg-surface-pressed',
            )}
            disabled={disabled}
            key={option.value}
            onPress={() => onChange(option.value)}
            role="radio"
          >
            {option.icon ? <Icon name={option.icon} size="sm" tone={tone} /> : null}
            <Text numberOfLines={1} size="sm" tone={tone} weight="semibold">
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
