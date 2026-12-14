import type { ReactNode } from 'react';
import { View } from 'react-native';

import { t } from '@/core/i18n';

import { Text } from '../typography/Text';

export interface FormFieldProps {
  label: string;
  helpText?: string;
  error?: string;
  required?: boolean;
  /** El control del campo. */
  children: ReactNode;
  testID?: string;
}

/** Envoltorio de un campo: etiqueta arriba, control en medio y ayuda o error abajo. */
export function FormField({ label, helpText, error, required, children, testID }: FormFieldProps) {
  return (
    <View className="gap-1" testID={testID}>
      <View className="flex-row gap-1">
        <Text size="sm" weight="medium">
          {label}
        </Text>
        {required ? (
          <Text accessibilityLabel={t('common.required')} size="sm" tone="danger" weight="medium">
            {t('form.requiredMark')}
          </Text>
        ) : null}
      </View>
      {children}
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
  );
}
