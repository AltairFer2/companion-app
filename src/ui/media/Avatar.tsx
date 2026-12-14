import type { ReactNode } from 'react';
import { Image, Text as NativeText, View } from 'react-native';

import type { IconName, IconSize } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { useImageFallback } from './useImageFallback';

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

export interface AvatarProps {
  /** Nombre de la persona o del negocio. Es lo que anuncia el lector de pantalla. */
  name: string;
  /** Foto. Si falta o no carga, se muestra el icono o las iniciales. */
  imageUrl?: string | null;
  /** Icono elegido como imagen de perfil. Se usa cuando no hay foto. */
  icon?: IconName | null;
  size?: AvatarSize;
  testID?: string;
}

const SIZE_CLASS: Record<AvatarSize, string> = {
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-14 w-14',
  xl: 'h-24 w-24',
};

const INITIALS_CLASS: Record<AvatarSize, string> = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-lg',
  xl: 'text-3xl',
};

const ICON_SIZE: Record<AvatarSize, IconSize> = {
  sm: 'sm',
  md: 'md',
  lg: 'lg',
  xl: 'xl',
};

const MAX_INITIALS = 2;

/** «Ana López» → «AL». Un nombre vacío no deja iniciales. */
export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_INITIALS)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

/** Imagen de perfil redonda: la foto, o el icono elegido, o las iniciales. */
export function Avatar({ name, imageUrl, icon, size = 'md', testID }: AvatarProps) {
  const { showImage, handleError } = useImageFallback(imageUrl);
  const initials = initialsOf(name);

  let content: ReactNode;
  if (showImage && imageUrl) {
    content = (
      <Image
        className="h-full w-full"
        onError={handleError}
        resizeMode="cover"
        source={{ uri: imageUrl }}
      />
    );
  } else if (icon || !initials) {
    content = <Icon name={icon ?? 'account'} size={ICON_SIZE[size]} tone="primary" />;
  } else {
    content = (
      <NativeText
        className={cx('font-sans font-semibold text-primary-strong', INITIALS_CLASS[size])}
      >
        {initials}
      </NativeText>
    );
  }

  return (
    <View
      accessibilityLabel={name}
      accessible
      className={cx(
        'items-center justify-center overflow-hidden rounded-full border border-primary/40 bg-primary-soft',
        SIZE_CLASS[size],
      )}
      role="img"
      testID={testID}
    >
      {content}
    </View>
  );
}
