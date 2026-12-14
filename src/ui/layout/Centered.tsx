import type { ReactNode } from 'react';
import { View } from 'react-native';

import { cx } from '../internal/cx';

export type CenteredWidth = 'sm' | 'md';

export interface CenteredProps {
  children: ReactNode;
  /** Ancho máximo del contenido en pantallas grandes. En compacto ocupa todo el ancho. */
  width?: CenteredWidth;
  testID?: string;
}

const WIDTH_CLASS: Record<CenteredWidth, string> = {
  sm: 'max-w-modal-sm',
  md: 'max-w-modal',
};

/**
 * Centra su contenido en la pantalla y le pone un ancho máximo. Sirve para
 * pantallas de un solo bloque, como el inicio de sesión.
 */
export function Centered({ children, width = 'sm', testID }: CenteredProps) {
  return (
    <View className="w-full flex-1 items-center justify-center" testID={testID}>
      <View className={cx('w-full', WIDTH_CLASS[width])}>{children}</View>
    </View>
  );
}
