import type { ReactNode } from 'react';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';

import { IconButton } from '../actions/IconButton';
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

/** Acción aparte de la principal, en la esquina del mosaico. */
export interface TileAction {
  icon: IconName;
  /** Nombre de la acción para el lector de pantalla. */
  label: string;
  onPress: () => void;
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
  /** Segunda acción, con su propio botón: tocarla no dispara `onPress`. */
  action?: TileAction;
  /** Cuenta corta en la esquina, como las piezas que ya van en una venta. */
  badge?: string;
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
  action,
  badge,
  accessibilityLabel,
  testID,
}: TileProps) {
  const { showImage, handleError } = useImageFallback(imageUrl);
  const withPhoto = showImage && Boolean(imageUrl);
  const tile = (
    <Pressable
      accessibilityLabel={
        accessibilityLabel ?? [title, overline, detail, subtitle, badge].filter(Boolean).join(', ')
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
      {badge ? (
        // En la esquina contraria a la de la segunda acción, para que no se tapen.
        <View className="absolute left-1 top-1 rounded-full bg-surface px-2 py-0.5">
          <Text size="xs" weight="bold">
            {badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
  if (!action) {
    return tile;
  }
  // El botón va junto al mosaico, no dentro: un botón no puede contener a otro.
  return (
    <View>
      {tile}
      <View className="absolute right-1 top-1 rounded-lg bg-surface">
        <IconButton
          accessibilityLabel={action.label}
          icon={action.icon}
          onPress={action.onPress}
          size="sm"
        />
      </View>
    </View>
  );
}

export interface TileGridProps<Item> {
  items: readonly Item[];
  getKey: (item: Item) => string;
  renderTile: (item: Item) => ReactNode;
  accessibilityLabel?: string;
}

/** Ancho, en px, desde el que un mosaico se lee bien en pantalla grande. */
const TILE_MIN_WIDTH_PX = 200;
const MIN_TILES_PER_ROW = 2;

/** Cuántos mosaicos caben en un renglón de ese ancho. */
export function tilesPerRow(width: number): number {
  return Math.max(MIN_TILES_PER_ROW, Math.floor(width / TILE_MIN_WIDTH_PX));
}

/**
 * Acomoda mosaicos: dos por renglón en teléfono y, en pantalla grande, los que
 * quepan en el ancho que le deja la pantalla.
 */
export function TileGrid<Item>({
  items,
  getKey,
  renderTile,
  accessibilityLabel,
}: TileGridProps<Item>) {
  const [perRow, setPerRow] = useState<number | null>(null);
  // Hasta medir el espacio se usan las clases: dos en teléfono y cinco en pantalla grande.
  const itemStyle = perRow === null ? undefined : ({ width: `${100 / perRow}%` } as const);
  return (
    <View
      accessibilityLabel={accessibilityLabel}
      className="-m-1 flex-row flex-wrap"
      onLayout={(event) => setPerRow(tilesPerRow(event.nativeEvent.layout.width))}
      role="list"
    >
      {items.map((item) => (
        <View
          className="w-1/2 p-1 expanded:w-1/5"
          key={getKey(item)}
          role="listitem"
          style={itemStyle}
        >
          {renderTile(item)}
        </View>
      ))}
    </View>
  );
}
