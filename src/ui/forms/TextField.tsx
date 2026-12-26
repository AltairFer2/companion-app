import type { TextInputProps } from 'react-native';
import { TextInput } from 'react-native';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { INPUT_TEXT_CLASS, InputFrame } from '../internal/InputFrame';
import { useFocusState } from '../internal/useFocusState';
import type { FieldProps } from './fieldProps';
import { fieldAccessibilityProps } from './fieldProps';
import { FormField } from './FormField';

export type TextFieldType = 'text' | 'email' | 'password' | 'phone' | 'url';

export interface TextFieldProps extends FieldProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  /** Ajusta teclado, mayúsculas y autocompletado al tipo de dato. */
  type?: TextFieldType;
  /** Campo de varias líneas, para notas y descripciones. */
  multiline?: boolean;
  /** Con `multiline`, un recuadro alto para textos largos, como una plantilla. */
  tall?: boolean;
  maxLength?: number;
  autoFocus?: boolean;
  leadingIcon?: IconName;
  onBlur?: () => void;
  /** Se llama al pulsar la tecla de aceptar del teclado. */
  onSubmit?: () => void;
}

type KeyboardProps = Pick<
  TextInputProps,
  'keyboardType' | 'autoCapitalize' | 'autoCorrect' | 'secureTextEntry' | 'autoComplete'
>;

const KEYBOARD_PROPS: Record<TextFieldType, KeyboardProps> = {
  text: {},
  email: {
    keyboardType: 'email-address',
    autoCapitalize: 'none',
    autoCorrect: false,
    autoComplete: 'email',
  },
  password: { secureTextEntry: true, autoCapitalize: 'none', autoCorrect: false },
  phone: { keyboardType: 'phone-pad', autoComplete: 'tel' },
  url: { keyboardType: 'url', autoCapitalize: 'none', autoCorrect: false },
};

/** Campo de texto con etiqueta, ayuda y error. */
export function TextField({
  label,
  helpText,
  error,
  required,
  disabled = false,
  testID,
  value,
  onChangeText,
  placeholder,
  type = 'text',
  multiline = false,
  tall = false,
  maxLength,
  autoFocus,
  leadingIcon,
  onBlur,
  onSubmit,
}: TextFieldProps) {
  const { focused, handleFocus, handleBlur } = useFocusState(onBlur);

  return (
    <FormField error={error} helpText={helpText} label={label} required={required}>
      <InputFrame
        alignTop={multiline}
        disabled={disabled}
        focused={focused}
        invalid={Boolean(error)}
      >
        {leadingIcon ? <Icon name={leadingIcon} tone="muted" /> : null}
        <TextInput
          {...KEYBOARD_PROPS[type]}
          {...fieldAccessibilityProps({ label, helpText, error, required })}
          autoFocus={autoFocus}
          className={cx(INPUT_TEXT_CLASS, multiline && (tall ? 'min-h-long-text' : 'min-h-16'))}
          editable={!disabled}
          maxLength={maxLength}
          multiline={multiline}
          onBlur={handleBlur}
          onChangeText={onChangeText}
          onFocus={handleFocus}
          onSubmitEditing={onSubmit}
          placeholder={placeholder}
          testID={testID}
          textAlignVertical={multiline ? 'top' : 'center'}
          value={value}
        />
      </InputFrame>
    </FormField>
  );
}
