import { View } from 'react-native';

export interface DividerProps {
  orientation?: 'horizontal' | 'vertical';
  testID?: string;
}

/** Línea que separa bloques de contenido. */
export function Divider({ orientation = 'horizontal', testID }: DividerProps) {
  return (
    <View
      className={
        orientation === 'horizontal' ? 'h-px self-stretch bg-border' : 'w-px self-stretch bg-border'
      }
      role="separator"
      testID={testID}
    />
  );
}
