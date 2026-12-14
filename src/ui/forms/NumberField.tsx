import { useState } from 'react';
import { TextInput } from 'react-native';

import { cx } from '../internal/cx';
import { INPUT_TEXT_CLASS, InputFrame } from '../internal/InputFrame';
import { useFocusState } from '../internal/useFocusState';
import { Text } from '../typography/Text';
import type { FieldProps } from './fieldProps';
import { fieldAccessibilityProps } from './fieldProps';
import { FormField } from './FormField';
import { clampNumber, formatNumberValue, parseNumberText, sanitizeNumberText } from './numberText';

export interface NumberFieldProps extends FieldProps {
  /** Valor numérico, o `null` cuando el campo está vacío. */
  value: number | null;
  onChangeValue: (value: number | null) => void;
  /** Máximo de decimales. 0 (por omisión) es un entero; 2 sirve para dinero. */
  decimals?: number;
  /** Al salir del campo rellena los decimales con ceros (12.5 → 12.50). Pensado para dinero. */
  padDecimals?: boolean;
  /** Límites. Se aplican al salir del campo. */
  min?: number;
  max?: number;
  allowNegative?: boolean;
  /** Texto fijo antes del número, como «$». */
  prefix?: string;
  /** Texto fijo después del número, como «kg» o «pzas». */
  suffix?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onBlur?: () => void;
  onSubmit?: () => void;
}

function keyboardTypeFor(decimals: number, allowNegative: boolean) {
  if (allowNegative) {
    // Los teclados solo numéricos de Android no traen el signo menos.
    return 'numeric';
  }
  return decimals > 0 ? 'decimal-pad' : 'number-pad';
}

/** Campo numérico para cantidades y dinero. Entrega un número, no texto. */
export function NumberField({
  label,
  helpText,
  error,
  required,
  disabled = false,
  testID,
  value,
  onChangeValue,
  decimals = 0,
  padDecimals = false,
  min,
  max,
  allowNegative = false,
  prefix,
  suffix,
  placeholder,
  autoFocus,
  onBlur,
  onSubmit,
}: NumberFieldProps) {
  // Borrador de lo que el usuario escribe. Permite estados intermedios como
  // «12.» que todavía no son el número final.
  const [draft, setDraft] = useState(() => formatNumberValue(value, decimals, padDecimals));

  const normalizeOnBlur = () => {
    const parsed = parseNumberText(draft);
    const normalized = parsed === null ? null : clampNumber(parsed, min, max);
    setDraft(formatNumberValue(normalized, decimals, padDecimals));
    if (normalized !== value) {
      onChangeValue(normalized);
    }
    onBlur?.();
  };
  const { focused, handleFocus, handleBlur } = useFocusState(normalizeOnBlur);

  // Si el dueño cambia el valor por fuera (por ejemplo, al reiniciar el
  // formulario), el borrador ya no lo representa y se muestra el valor nuevo.
  const draftMatchesValue = parseNumberText(draft) === value;
  const displayText = draftMatchesValue ? draft : formatNumberValue(value, decimals, padDecimals);

  const handleChangeText = (raw: string) => {
    const sanitized = sanitizeNumberText(raw, { decimals, allowNegative });
    setDraft(sanitized);
    const parsed = parseNumberText(sanitized);
    if (parsed !== value) {
      onChangeValue(parsed);
    }
  };

  return (
    <FormField error={error} helpText={helpText} label={label} required={required}>
      <InputFrame disabled={disabled} focused={focused} invalid={Boolean(error)}>
        {prefix ? <Text tone="muted">{prefix}</Text> : null}
        <TextInput
          {...fieldAccessibilityProps({ label, helpText, error, required })}
          autoFocus={autoFocus}
          className={cx(INPUT_TEXT_CLASS, 'tabular-nums')}
          editable={!disabled}
          keyboardType={keyboardTypeFor(decimals, allowNegative)}
          onBlur={handleBlur}
          onChangeText={handleChangeText}
          onFocus={handleFocus}
          onSubmitEditing={onSubmit}
          placeholder={placeholder}
          testID={testID}
          value={displayText}
        />
        {suffix ? <Text tone="muted">{suffix}</Text> : null}
      </InputFrame>
    </FormField>
  );
}
