import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { t } from '@/core/i18n';

import { Modal } from '../feedback/Modal';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESSABLE_CLASS } from '../internal/interaction';
import { Text } from '../typography/Text';
import type { FieldProps } from './fieldProps';
import { fieldAccessibilityProps } from './fieldProps';
import { FormField } from './FormField';
import { SearchField } from './SearchField';

export type SelectValue = string | number;

export interface SelectOption<Value extends SelectValue = string> {
  value: Value;
  label: string;
}

export interface SelectProps<Value extends SelectValue = string> extends FieldProps {
  options: readonly SelectOption<Value>[];
  /** Valor elegido, o `null` si no hay ninguno. */
  value: Value | null;
  /** Recibe `null` solo cuando el campo es `clearable` y el usuario quita la selección. */
  onChange: (value: Value | null) => void;
  placeholder?: string;
  /** Agrega una opción para dejar el campo sin selección. */
  clearable?: boolean;
  /** Agrega un buscador sobre la lista, para listas largas. */
  searchable?: boolean;
}

const DIACRITICS_PATTERN = /[̀-ͯ]/g;

/** Texto sin mayúsculas ni acentos, para que «Papeleria» encuentre «Papelería». */
function normalizeForSearch(text: string): string {
  return text.normalize('NFD').replace(DIACRITICS_PATTERN, '').toLowerCase().trim();
}

interface OptionRowProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

function OptionRow({ label, selected, onPress }: OptionRowProps) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      className={cx(
        'min-h-touch flex-row items-center justify-between gap-3 rounded-lg px-3',
        PRESSABLE_CLASS,
        selected ? 'bg-primary-soft' : 'hover:bg-surface-muted active:bg-surface-pressed',
      )}
      onPress={onPress}
      role="radio"
    >
      <View className="shrink">
        <Text weight={selected ? 'semibold' : 'regular'}>{label}</Text>
      </View>
      {selected ? <Icon name="check" tone="primary" /> : null}
    </Pressable>
  );
}

/**
 * Lista de opciones. Se abre en una ventana modal, igual en Android y en web,
 * así que no depende del selector nativo de cada plataforma.
 */
export function Select<Value extends SelectValue = string>({
  label,
  helpText,
  error,
  required,
  disabled = false,
  testID,
  options,
  value,
  onChange,
  placeholder = t('select.placeholder'),
  clearable = false,
  searchable = false,
}: SelectProps<Value>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const selectedOption = options.find((option) => option.value === value);
  const normalizedQuery = normalizeForSearch(query);
  const visibleOptions = normalizedQuery
    ? options.filter((option) => normalizeForSearch(option.label).includes(normalizedQuery))
    : options;

  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const choose = (nextValue: Value | null) => {
    onChange(nextValue);
    close();
  };

  const { accessibilityLabel, ...accessibilityProps } = fieldAccessibilityProps({
    label,
    helpText,
    error,
    required,
  });

  return (
    <FormField error={error} helpText={helpText} label={label} required={required}>
      <Pressable
        {...accessibilityProps}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ expanded: open, disabled }}
        accessibilityValue={{ text: selectedOption?.label ?? placeholder }}
        className={cx(
          'min-h-touch flex-row items-center justify-between gap-2 rounded-lg border bg-surface px-3',
          PRESSABLE_CLASS,
          error ? 'border-danger' : 'border-border-strong',
          disabled ? 'bg-surface-muted opacity-60' : 'hover:border-primary hover:bg-surface-muted',
        )}
        disabled={disabled}
        onPress={() => setOpen(true)}
        role="combobox"
        testID={testID}
      >
        <View className="shrink">
          <Text numberOfLines={1} tone={selectedOption ? 'default' : 'muted'}>
            {selectedOption?.label ?? placeholder}
          </Text>
        </View>
        <Icon name="chevron-down" tone="muted" />
      </Pressable>

      <Modal onClose={close} size="sm" title={label} visible={open}>
        {searchable ? (
          <SearchField
            onChangeText={setQuery}
            placeholder={t('select.searchPlaceholder')}
            value={query}
          />
        ) : null}
        <View className="gap-1" role="radiogroup">
          {clearable && !normalizedQuery ? (
            <OptionRow
              label={t('select.none')}
              onPress={() => choose(null)}
              selected={value === null}
            />
          ) : null}
          {visibleOptions.map((option) => (
            <OptionRow
              key={option.value}
              label={option.label}
              onPress={() => choose(option.value)}
              selected={option.value === value}
            />
          ))}
          {visibleOptions.length === 0 ? <Text tone="muted">{t('select.noOptions')}</Text> : null}
        </View>
      </Modal>
    </FormField>
  );
}
