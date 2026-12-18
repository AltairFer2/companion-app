import type { ButtonSize } from '../actions/Button';
import type { ButtonVariant } from '../actions/buttonStyles';
import type { IconName } from '../icons/Icon';

import type { PickedFile } from './imageFile';

export interface FileButtonProps {
  label: string;
  /**
   * Tipos que se aceptan. En web se pasan tal cual al selector, así que
   * conviene incluir extensiones (`.csv`); en Android solo cuentan los tipos
   * MIME (`text/csv`).
   */
  accept: readonly string[];
  onPick: (file: PickedFile) => void;
  /** El selector del sistema falló. Recibe el mensaje que se muestra. */
  onError?: (message: string) => void;
  icon?: IconName;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
}
