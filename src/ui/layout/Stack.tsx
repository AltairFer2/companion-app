import type { ReactNode } from 'react';
import { View } from 'react-native';

import { cx } from '../internal/cx';
import { GAP_CLASS, PADDING_CLASS } from '../internal/spacing';
import type { Space } from '../types';

export type StackAlign = 'start' | 'center' | 'end' | 'stretch';
export type StackJustify = 'start' | 'center' | 'end' | 'between';

interface FlexProps {
  children?: ReactNode;
  /** Separación entre los hijos. */
  gap?: Space;
  padding?: Space;
  /** Alineación en el eje cruzado. */
  align?: StackAlign;
  /** Distribución en el eje principal. */
  justify?: StackJustify;
  /**
   * Ocupa el espacio libre de su contenedor. Úsalo dentro de una `Row` o de un
   * contenedor con alto definido; para columnas adaptables usa `Columns`.
   */
  grow?: boolean;
  testID?: string;
}

export type StackProps = FlexProps;

export interface RowProps extends FlexProps {
  /** Pasa a la siguiente línea cuando los hijos no caben. */
  wrap?: boolean;
}

const ALIGN_CLASS: Record<StackAlign, string> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
};

const JUSTIFY_CLASS: Record<StackJustify, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
};

/** Apila a sus hijos en columna. */
export function Stack({
  children,
  gap = 'none',
  padding = 'none',
  align = 'stretch',
  justify = 'start',
  grow = false,
  testID,
}: StackProps) {
  return (
    <View
      className={cx(
        'flex-col',
        GAP_CLASS[gap],
        PADDING_CLASS[padding],
        ALIGN_CLASS[align],
        JUSTIFY_CLASS[justify],
        grow && 'flex-1',
      )}
      testID={testID}
    >
      {children}
    </View>
  );
}

/** Coloca a sus hijos en fila. */
export function Row({
  children,
  gap = 'none',
  padding = 'none',
  align = 'center',
  justify = 'start',
  grow = false,
  wrap = false,
  testID,
}: RowProps) {
  return (
    <View
      className={cx(
        'flex-row',
        GAP_CLASS[gap],
        PADDING_CLASS[padding],
        ALIGN_CLASS[align],
        JUSTIFY_CLASS[justify],
        grow && 'flex-1',
        wrap && 'flex-wrap',
      )}
      testID={testID}
    >
      {children}
    </View>
  );
}
