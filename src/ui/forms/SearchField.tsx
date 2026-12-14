import { TextInput } from 'react-native';

import { t } from '@/core/i18n';

import { IconButton } from '../actions/IconButton';
import { Icon } from '../icons/Icon';
import { INPUT_TEXT_CLASS, InputFrame } from '../internal/InputFrame';
import { useFocusState } from '../internal/useFocusState';

export interface SearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  /** Texto de ejemplo y, si no se pasa `accessibilityLabel`, nombre del campo. */
  placeholder?: string;
  accessibilityLabel?: string;
  /** Se llama al pulsar la tecla de buscar del teclado. */
  onSubmit?: () => void;
  autoFocus?: boolean;
  disabled?: boolean;
  testID?: string;
}

/** Campo de búsqueda con botón para borrar lo escrito. */
export function SearchField({
  value,
  onChangeText,
  placeholder = t('search.placeholder'),
  accessibilityLabel,
  onSubmit,
  autoFocus,
  disabled = false,
  testID,
}: SearchFieldProps) {
  const { focused, handleFocus, handleBlur } = useFocusState();

  return (
    <InputFrame disabled={disabled} focused={focused} invalid={false}>
      <Icon name="magnify" tone="muted" />
      <TextInput
        accessibilityLabel={accessibilityLabel ?? placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        className={INPUT_TEXT_CLASS}
        editable={!disabled}
        onBlur={handleBlur}
        onChangeText={onChangeText}
        onFocus={handleFocus}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        returnKeyType="search"
        role="searchbox"
        testID={testID}
        value={value}
      />
      {value && !disabled ? (
        <IconButton
          accessibilityLabel={t('search.clear')}
          icon="close"
          onPress={() => onChangeText('')}
          size="sm"
        />
      ) : null}
    </InputFrame>
  );
}
