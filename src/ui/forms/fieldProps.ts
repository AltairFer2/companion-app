import { Platform } from 'react-native';

import { t } from '@/core/i18n';

/** Propiedades que comparten todos los campos de formulario. */
export interface FieldProps {
  label: string;
  /** Texto de ayuda bajo el campo. Lo sustituye el error cuando lo hay. */
  helpText?: string;
  /** Mensaje de error. Si llega, el campo se marca como inválido. */
  error?: string;
  required?: boolean;
  disabled?: boolean;
  testID?: string;
}

type FieldMessages = Pick<FieldProps, 'label' | 'helpText' | 'error' | 'required'>;

/**
 * Nombre, pista y validez que el control anuncia al lector de pantalla. La
 * etiqueta visible la dibuja `FormField`; esto la asocia con el control.
 */
export function fieldAccessibilityProps({ label, helpText, error, required }: FieldMessages) {
  return {
    accessibilityLabel: required ? t('form.requiredLabel', { label }) : label,
    accessibilityHint: error ?? helpText,
    // `aria-invalid` solo existe en web; en Android el error se lee desde la pista.
    ...(Platform.OS === 'web' ? { 'aria-invalid': Boolean(error) } : undefined),
  };
}
