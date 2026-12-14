import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';

import { cx } from '../internal/cx';
import { GAP_CLASS, PADDING_CLASS } from '../internal/spacing';
import type { Space } from '../types';

export interface ScrollAreaProps {
  children: ReactNode;
  horizontal?: boolean;
  padding?: Space;
  gap?: Space;
  /** Ocupa el espacio libre de su contenedor. Sin esto mide lo que su contenido. */
  grow?: boolean;
  testID?: string;
}

/** Zona con desplazamiento propio. */
export function ScrollArea({
  children,
  horizontal = false,
  padding = 'none',
  gap = 'none',
  grow = false,
  testID,
}: ScrollAreaProps) {
  return (
    <ScrollView
      className={cx(grow ? 'flex-1' : 'grow-0')}
      contentContainerClassName={cx(PADDING_CLASS[padding], GAP_CLASS[gap])}
      horizontal={horizontal}
      keyboardShouldPersistTaps="handled"
      testID={testID}
    >
      {children}
    </ScrollView>
  );
}
