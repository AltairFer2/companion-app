import type { ReactNode } from 'react';
import { Image, View } from 'react-native';

import { cx } from '../internal/cx';
import { useImageFallback } from './useImageFallback';

export type CoverHeight = 'sm' | 'md' | 'lg';

export interface CoverProps {
  /** Imagen de portada. Si falta o no carga, se muestra el degradado de la marca. */
  imageUrl?: string | null;
  height?: CoverHeight;
  /**
   * Contenido encima de la portada, pegado abajo. El fondo siempre es oscuro,
   * con imagen o sin ella: usa el tono `onMedia` en sus textos e iconos.
   */
  children?: ReactNode;
  /** Describe la imagen. Sin él, la portada es decorativa. */
  accessibilityLabel?: string;
  testID?: string;
}

const HEIGHT_CLASS: Record<CoverHeight, string> = {
  sm: 'min-h-32',
  md: 'min-h-40',
  lg: 'min-h-[224px]',
};

/** Portada ancha: la cabecera de un perfil, de un negocio o del tablero de inicio. */
export function Cover({
  imageUrl,
  height = 'md',
  children,
  accessibilityLabel,
  testID,
}: CoverProps) {
  const { showImage, handleError } = useImageFallback(imageUrl);
  const hasImage = showImage && Boolean(imageUrl);

  return (
    <View
      className={cx(
        // El morado liso es el respaldo de Android, que no dibuja el degradado.
        'overflow-hidden rounded-2xl border border-border bg-brand-deep web:bg-brand-cover',
        HEIGHT_CLASS[height],
      )}
      testID={testID}
    >
      {hasImage && imageUrl ? (
        <>
          <Image
            accessibilityLabel={accessibilityLabel}
            accessible={Boolean(accessibilityLabel)}
            className="absolute inset-0 h-full w-full"
            onError={handleError}
            resizeMode="cover"
            source={{ uri: imageUrl }}
          />
          {/* Velo que asegura el contraste del texto sobre cualquier foto. */}
          <View
            className="absolute inset-0 native:bg-black/50 web:bg-media-scrim"
            pointerEvents="none"
          />
        </>
      ) : null}
      {children ? (
        <View className="flex-1 justify-end gap-2 p-4 expanded:p-6">{children}</View>
      ) : null}
    </View>
  );
}
