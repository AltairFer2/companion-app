import type { ImageSourcePropType } from 'react-native';
import { Image, Pressable, Text as NativeText } from 'react-native';

import { cx } from '../internal/cx';
import { PRESS_SCALE_CLASS, PRESSABLE_CLASS } from '../internal/interaction';
import { Spinner } from '../internal/Spinner';

// La «G» oficial de Google, sin modificar. Metro la entrega como recurso en Android y en web.
const GOOGLE_LOGO: ImageSourcePropType = require('./google-g.png');

// En web, una imagen empaquetada trae su tamaño original como estilo y le gana
// a las clases; por eso el lado del logotipo va como estilo y no como `h-5 w-5`.
const GOOGLE_LOGO_SIZE_PX = 20;
const GOOGLE_LOGO_STYLE = { width: GOOGLE_LOGO_SIZE_PX, height: GOOGLE_LOGO_SIZE_PX } as const;

export interface GoogleButtonProps {
  /** Texto del botón; por ejemplo, «Continuar con Google». */
  label: string;
  onPress: () => void;
  /** Muestra un indicador de actividad y bloquea el botón mientras dura el inicio de sesión. */
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
}

/**
 * Botón de inicio de sesión con Google. Sigue los lineamientos de marca de
 * Google: la «G» en sus cuatro colores sin alterar, fondo blanco con borde
 * gris en el tema claro y fondo oscuro con borde gris en el tema oscuro
 * (los colores exactos están en la paleta, con el prefijo `google-`).
 */
export function GoogleButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  testID,
}: GoogleButtonProps) {
  const isBlocked = disabled || loading;

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityState={{ disabled: isBlocked, busy: loading }}
      className={cx(
        'min-h-touch-lg flex-row items-center justify-center gap-3 rounded-full border border-google-border bg-google-surface px-6',
        PRESSABLE_CLASS,
        isBlocked
          ? 'opacity-50'
          : cx(PRESS_SCALE_CLASS, 'hover:border-primary active:opacity-80 web:hover:shadow-neon'),
      )}
      disabled={isBlocked}
      onPress={onPress}
      role="button"
      testID={testID}
    >
      {loading ? (
        <Spinner tone="muted" />
      ) : (
        <Image
          accessibilityElementsHidden
          aria-hidden
          importantForAccessibility="no"
          source={GOOGLE_LOGO}
          style={GOOGLE_LOGO_STYLE}
        />
      )}
      <NativeText className="font-sans text-base font-medium text-google-text">{label}</NativeText>
    </Pressable>
  );
}
