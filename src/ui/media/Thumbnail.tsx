import { Image, View } from 'react-native';

import type { IconName, IconSize } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { useImageFallback } from './useImageFallback';

export type ThumbnailSize = 'sm' | 'md' | 'lg';

export interface ThumbnailProps {
  /** Qué muestra la miniatura. Es lo que anuncia el lector de pantalla. */
  accessibilityLabel: string;
  imageUrl?: string | null;
  /** Icono que se muestra cuando no hay imagen o no carga. */
  fallbackIcon?: IconName;
  size?: ThumbnailSize;
  testID?: string;
}

const SIZE_CLASS: Record<ThumbnailSize, string> = {
  sm: 'h-10 w-10',
  md: 'h-14 w-14',
  lg: 'h-20 w-20',
};

const ICON_SIZE: Record<ThumbnailSize, IconSize> = {
  sm: 'md',
  md: 'lg',
  lg: 'xl',
};

/** Miniatura cuadrada de esquinas redondeadas, para listas y tablas. */
export function Thumbnail({
  accessibilityLabel,
  imageUrl,
  fallbackIcon = 'image-outline',
  size = 'md',
  testID,
}: ThumbnailProps) {
  const { showImage, handleError } = useImageFallback(imageUrl);

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessible
      className={cx(
        'items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-muted',
        SIZE_CLASS[size],
      )}
      role="img"
      testID={testID}
    >
      {showImage && imageUrl ? (
        <Image
          className="h-full w-full"
          onError={handleError}
          resizeMode="cover"
          source={{ uri: imageUrl }}
        />
      ) : (
        <Icon name={fallbackIcon} size={ICON_SIZE[size]} tone="muted" />
      )}
    </View>
  );
}
