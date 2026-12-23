import { Pressable, ScrollView, View } from 'react-native';

import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESS_SCALE_CLASS, PRESSABLE_CLASS } from '../internal/interaction';
import { Text } from '../typography/Text';

export interface ChipOption {
  value: string;
  label: string;
}

export interface ChipGroupProps {
  /** Qué agrupan las fichas. Se lee arriba de ellas y lo anuncia el lector de pantalla. */
  label: string;
  options: readonly ChipOption[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  disabled?: boolean;
  /**
   * Las fichas van en un solo renglón que se desliza, en lugar de ocupar varios:
   * para el teléfono, donde muchas fichas esconderían lo que filtran.
   */
  singleRow?: boolean;
  testID?: string;
}

/**
 * Fichas que se encienden y se apagan con un toque: los filtros de una lista o
 * las palabras sugeridas para armar un nombre.
 */
export function ChipGroup({
  label,
  options,
  selected,
  onToggle,
  disabled = false,
  singleRow = false,
  testID,
}: ChipGroupProps) {
  const chips = options.map((option) => {
    const isOn = selected.includes(option.value);
    return (
      <Pressable
        accessibilityLabel={option.label}
        accessibilityState={{ checked: isOn, disabled }}
        className={cx(
          'min-h-touch-sm flex-row items-center gap-1 rounded-full border px-3',
          isOn
            ? 'border-primary bg-primary-soft'
            : 'border-border bg-surface hover:bg-surface-muted',
          PRESSABLE_CLASS,
          PRESS_SCALE_CLASS,
          disabled && 'opacity-50',
        )}
        disabled={disabled}
        key={option.value}
        onPress={() => onToggle(option.value)}
        role="checkbox"
      >
        {isOn ? <Icon name="check" size="sm" tone="primary" /> : null}
        <Text size="sm" tone={isOn ? 'primary' : 'default'} weight="medium">
          {option.label}
        </Text>
      </Pressable>
    );
  });
  return (
    <View accessibilityLabel={label} className="gap-1.5" role="group" testID={testID}>
      <Text size="sm" tone="muted">
        {label}
      </Text>
      {singleRow ? (
        <ScrollView
          contentContainerClassName="gap-2"
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
          testID={testID ? `${testID}-row` : undefined}
        >
          {chips}
        </ScrollView>
      ) : (
        <View className="flex-row flex-wrap gap-2">{chips}</View>
      )}
    </View>
  );
}
