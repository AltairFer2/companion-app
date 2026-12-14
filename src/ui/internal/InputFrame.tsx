import type { ReactNode } from 'react';
import { View } from 'react-native';

import { cx } from './cx';
import { PRESS_TRANSITION_CLASS } from './interaction';

interface InputFrameProps {
  children: ReactNode;
  focused: boolean;
  invalid: boolean;
  disabled: boolean;
  /** Alinea el contenido arriba, para campos de varias líneas. */
  alignTop?: boolean;
}

/** Clases del `TextInput` que va dentro del marco. */
export const INPUT_TEXT_CLASS =
  'min-w-0 flex-1 py-2 font-sans text-base text-text placeholder:text-text-muted web:outline-none';

function borderClass(focused: boolean, invalid: boolean): string {
  if (invalid) {
    return 'border-danger';
  }
  return focused ? 'border-primary' : 'border-border-strong';
}

/** Marco con borde que comparten los campos de texto, número y búsqueda. */
export function InputFrame({ children, focused, invalid, disabled, alignTop }: InputFrameProps) {
  return (
    <View
      className={cx(
        'min-h-touch flex-row gap-2 rounded-lg border bg-surface px-3',
        PRESS_TRANSITION_CLASS,
        alignTop ? 'items-start' : 'items-center',
        borderClass(focused, invalid),
        // El borde por sí solo es un cambio sutil: en web se refuerza con un anillo de luz.
        focused && 'web:shadow-focus',
        disabled ? 'bg-surface-muted opacity-60' : !focused && !invalid && 'hover:border-primary',
      )}
    >
      {children}
    </View>
  );
}
