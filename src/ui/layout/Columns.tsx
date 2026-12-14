import type { ReactNode } from 'react';
import { Children } from 'react';
import { View } from 'react-native';

import { cx } from '../internal/cx';
import { GAP_CLASS } from '../internal/spacing';
import type { Space } from '../types';

export interface ColumnsProps {
  /** Cada hijo directo es una columna. */
  children: ReactNode;
  gap?: Space;
  /**
   * Columnas que se reservan en expandido. Si hay menos hijos, el espacio que
   * sobra queda vacío en lugar de estirar a los que hay; sirve para que la
   * última fila de una rejilla conserve el ancho de las demás.
   */
  columns?: number;
  testID?: string;
}

/**
 * Columnas adaptables: en expandido reparte a sus hijos en columnas del mismo
 * ancho; en compacto los apila a todo el ancho. Es la forma de armar
 * formularios de dos o tres columnas.
 */
export function Columns({ children, gap = 'md', columns, testID }: ColumnsProps) {
  const items = Children.toArray(children);
  const emptyColumns = Math.max(0, (columns ?? 0) - items.length);

  return (
    <View
      className={cx('flex-col expanded:flex-row expanded:items-start', GAP_CLASS[gap])}
      testID={testID}
    >
      {items.map((child, index) => (
        // El orden de las columnas es fijo, así que el índice sirve de clave.
        <View className="expanded:flex-1" key={index}>
          {child}
        </View>
      ))}
      {Array.from({ length: emptyColumns }, (_, index) => (
        // En compacto no ocupan lugar: ahí las columnas van apiladas.
        <View className="hidden expanded:flex expanded:flex-1" key={`empty-${index}`} />
      ))}
    </View>
  );
}
