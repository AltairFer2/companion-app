import type { TextTone } from '../typography/Text';

/**
 * `dangerGhost` es la versión discreta de `danger`: solo el icono o el texto
 * van en rojo y el fondo aparece al pasar el cursor o presionar. Es la de las
 * acciones delicadas que se repiten en cada fila de una tabla.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'dangerGhost';

/** Fondo, borde y estados de cada variante. Lo comparten `Button` e `IconButton`. */
export const BUTTON_VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary:
    'border-primary bg-primary hover:border-primary-strong hover:bg-primary-strong active:bg-primary-strong web:hover:shadow-neon-sm',
  secondary:
    'border-border-strong bg-surface hover:border-primary hover:bg-surface-muted active:bg-surface-pressed',
  danger:
    'border-danger bg-danger hover:border-danger-strong hover:bg-danger-strong active:bg-danger-strong',
  ghost: 'border-transparent bg-transparent hover:bg-surface-pressed active:bg-surface-pressed',
  dangerGhost: 'border-transparent bg-transparent hover:bg-danger-soft active:bg-danger-soft',
};

/** Color del texto y del icono sobre cada variante. */
export const BUTTON_CONTENT_TONE: Record<ButtonVariant, TextTone> = {
  primary: 'inverse',
  secondary: 'default',
  danger: 'inverse',
  ghost: 'primary',
  dangerGhost: 'danger',
};

export const BUTTON_DISABLED_CLASS = 'opacity-50';
