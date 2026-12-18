import type { ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESS_SCALE_CLASS, PRESSABLE_CLASS } from '../internal/interaction';
import { useImageFallback } from '../media/useImageFallback';
import tiles from '../theme/tiles.json';
import { Text } from '../typography/Text';

/** Cuántos colores de mosaico hay: `bg-tile-1` a `bg-tile-10`. */
export const TILE_COLOR_COUNT = Object.keys(tiles).length;

// Clases escritas completas para que Tailwind las encuentre al leer el código.
const TILE_BACKGROUND = [
  'bg-tile-1',
  'bg-tile-2',
  'bg-tile-3',
  'bg-tile-4',
  'bg-tile-5',
  'bg-tile-6',
  'bg-tile-7',
  'bg-tile-8',
  'bg-tile-9',
  'bg-tile-10',
] as const;

/**
 * Color estable para un texto: la misma categoría siempre da el mismo color,
 * sin importar en qué página o en qué orden aparezca.
 */
export function tileColorFor(seed: string): number {
  let total = 0;
  for (const character of seed) {
    total = (total * 31 + (character.codePointAt(0) ?? 0)) % 100_003;
  }
  return total % TILE_COLOR_COUNT;
}

export interface TileProps {
  title: string;
  /** Línea pequeña sobre el título, como la marca de un producto. */
  overline?: string;
  /** Línea inferior, como el precio. */
  subtitle?: string;
  /** Línea pequeña bajo el título, como las presentaciones de un producto. */
  detail?: string;
  /** Foto del registro. Sin ella, o si no carga, se dibuja el arte generado. */
  imageUrl?: string | null;
  /** Icono del arte generado: lo que el registro es (un cuaderno, un lápiz…). */
  icon: IconName;
  /** Texto que decide el color del arte generado, como el nombre de la categoría. */
  colorSeed: string;
  onPress: () => void;
  /** Sustituye al título para el lector de pantalla. */
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Mosaico de un catálogo, como los de una caja registradora: nombre al centro
 * y precio abajo. Con foto, la foto llena el mosaico bajo un velo que deja leer
 * el texto; sin foto, un color de su grupo con su icono al fondo.
 */
export function Tile({
  title,
  overline,
  subtitle,
  detail,
  imageUrl,
  icon,
  colorSeed,
  onPress,
  accessibilityLabel,
  testID,
}: TileProps) {
  const { showImage, handleError } = useImageFallback(imageUrl);
  const withPhoto = showImage && Boolean(imageUrl);
  return (
    <Pressable
      accessibilityLabel={
        accessibilityLabel ?? [title, overline, detail, subtitle].filter(Boolean).join(', ')
      }
      className={cx(
        'h-36 overflow-hidden rounded-xl border border-border expanded:h-40',
        TILE_BACKGROUND[tileColorFor(colorSeed)],
        PRESSABLE_CLASS,
        PRESS_SCALE_CLASS,
        'web:hover:-translate-y-0.5 web:hover:border-neon web:hover:shadow-neon',
      )}
      onPress={onPress}
      role="button"
      testID={testID}
    >
      {withPhoto && imageUrl ? (
        <>
          <Image
            className="absolute inset-0 h-full w-full"
            onError={handleError}
            resizeMode="cover"
            source={{ uri: imageUrl }}
          />
          <View className="absolute inset-0 bg-black/45" />
        </>
      ) : (
        <View className="absolute inset-0 items-end justify-start p-2 opacity-30">
          <Icon name={icon} size="xl" tone="onMedia" />
        </View>
      )}
      <View className="flex-1 items-center justify-center px-3">
        {overline ? (
          <Text align="center" numberOfLines={1} size="xs" tone="onMedia" weight="medium">
            {overline}
          </Text>
        ) : null}
        <Text
          align="center"
          numberOfLines={detail || overline ? 2 : 3}
          tone="onMedia"
          weight="semibold"
        >
          {title}
        </Text>
        {detail ? (
          <Text align="center" numberOfLines={2} size="xs" tone="onMedia">
            {detail}
          </Text>
        ) : null}
      </View>
      {subtitle ? (
        <View className="items-center pb-2">
          <Text size="sm" tone="onMedia" weight="medium">
            {subtitle}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export interface TileGridProps<Item> {
  items: readonly Item[];
  getKey: (item: Item) => string;
  renderTile: (item: Item) => ReactNode;
  accessibilityLabel?: string;
}

/** Acomoda mosaicos: dos por renglón en teléfono y cinco en pantalla grande. */
export function TileGrid<Item>({
  items,
  getKey,
  renderTile,
  accessibilityLabel,
}: TileGridProps<Item>) {
  return (
    <View accessibilityLabel={accessibilityLabel} className="-m-1 flex-row flex-wrap" role="list">
      {items.map((item) => (
        <View className="w-1/2 p-1 expanded:w-1/5" key={getKey(item)} role="listitem">
          {renderTile(item)}
        </View>
      ))}
    </View>
  );
}
