import { View } from 'react-native';

import { Button } from '../actions/Button';
import { Text } from '../typography/Text';

export interface QuickAmount {
  /** Importe que se entrega al tocarlo. */
  value: number;
  /** Como se lee en el botón: «$100.00» o «Exacto». */
  label: string;
}

export interface QuickAmountsProps {
  /** Qué importe se está eligiendo. Se lee arriba y lo anuncia el lector de pantalla. */
  label: string;
  amounts: readonly QuickAmount[];
  onPick: (value: number) => void;
  disabled?: boolean;
  testID?: string;
}

/**
 * Importes que se eligen con un toque en lugar de escribirlos: lo que se recibe
 * en efectivo, un abono o un fondo de caja. Acompaña a un campo de importe, no
 * lo sustituye.
 */
export function QuickAmounts({
  label,
  amounts,
  onPick,
  disabled = false,
  testID,
}: QuickAmountsProps) {
  if (amounts.length === 0) {
    return null;
  }
  return (
    <View accessibilityLabel={label} className="gap-1.5" role="group" testID={testID}>
      <Text size="sm" tone="muted">
        {label}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {amounts.map((amount) => (
          <Button
            disabled={disabled}
            key={amount.label}
            label={amount.label}
            onPress={() => onPick(amount.value)}
            size="sm"
            variant="secondary"
          />
        ))}
      </View>
    </View>
  );
}
