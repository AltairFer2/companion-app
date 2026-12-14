import { ActivityIndicator, Platform } from 'react-native';

import type { TextTone } from '../typography/Text';
import { TEXT_TONE_CLASS } from '../typography/Text';

interface SpinnerProps {
  tone?: TextTone;
  size?: 'small' | 'large';
}

// En Android, NativeWind pasa el color de la clase a la propiedad `color`. En
// web el indicador es un SVG que solo hereda el color si se le pide `currentColor`.
const WEB_INHERITED_COLOR = Platform.OS === 'web' ? 'currentColor' : undefined;

/** Indicador de actividad con los colores del tema. Es decorativo: quien lo usa anuncia el estado. */
export function Spinner({ tone = 'primary', size = 'small' }: SpinnerProps) {
  return (
    <ActivityIndicator
      accessibilityElementsHidden
      className={TEXT_TONE_CLASS[tone]}
      color={WEB_INHERITED_COLOR}
      importantForAccessibility="no"
      size={size}
    />
  );
}
