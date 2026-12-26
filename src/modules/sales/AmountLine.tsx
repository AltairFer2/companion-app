import { formatMoney } from '@/core/format';
import { Row, Text } from '@/ui';

export interface AmountLineProps {
  label: string;
  amount: string;
  testID: string;
  strong?: boolean;
}

/** Un importe con su nombre, en un renglón: lo usan el cobro y su crédito. */
export function AmountLine({ label, amount, testID, strong = false }: AmountLineProps) {
  return (
    <Row justify="between">
      <Text size={strong ? 'lg' : 'md'} tone={strong ? 'default' : 'muted'} weight="semibold">
        {label}
      </Text>
      <Text size={strong ? 'xl' : 'md'} tabular testID={testID} weight={strong ? 'bold' : 'medium'}>
        {formatMoney(amount)}
      </Text>
    </Row>
  );
}
