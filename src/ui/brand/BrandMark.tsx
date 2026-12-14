import { View } from 'react-native';

import { cx } from '../internal/cx';

export type BrandMarkStyle = 'tile' | 'sign';

interface BrandMarkProps {
  /** Lado del isotipo, en px. */
  sizePx: number;
  /**
   * `tile` es el isotipo: mosaico morado con el dibujo en blanco. `sign` es el
   * mismo dibujo hecho con tubos de neón, para usarlo como ilustración.
   */
  style?: BrandMarkStyle;
}

// Proporciones del dibujo respecto al lado del isotipo. «Mitsu» es «tres» en
// japonés: tres barras que crecen, como las ventas, y un punto que las
// acompaña (el «companion»).
const TILE_RADIUS_RATIO = 0.28;
const BAR_WIDTH_RATIO = 0.13;
const BAR_GAP_RATIO = 0.09;
const BAR_HEIGHT_RATIOS = [0.24, 0.42, 0.6] as const;
const DOT_GAP_RATIO = 0.07;

const BAR_CLASS: Record<BrandMarkStyle, string> = {
  tile: 'rounded-full bg-white',
  sign: 'rounded-full border-2 border-neon bg-neon/20 web:shadow-neon-tube',
};

/**
 * Dibujo del isotipo de Companion Mitsu. Es geometría pura hecha con vistas,
 * así que no necesita una biblioteca de SVG y se ve igual en Android y en web.
 */
export function BrandMark({ sizePx, style = 'tile' }: BrandMarkProps) {
  const barWidth = Math.round(sizePx * BAR_WIDTH_RATIO);
  const [shortBar, ...tallerBars] = BAR_HEIGHT_RATIOS.map((ratio) => Math.round(sizePx * ratio));
  const barClass = BAR_CLASS[style];

  return (
    <View
      className={cx(
        'items-center justify-center',
        style === 'tile' &&
          'bg-brand web:bg-brand-tile web:shadow-neon-sm web:motion-safe:animate-fade-in',
      )}
      style={{
        width: sizePx,
        height: sizePx,
        borderRadius: Math.round(sizePx * TILE_RADIUS_RATIO),
      }}
    >
      <View className="flex-row items-end" style={{ gap: Math.round(sizePx * BAR_GAP_RATIO) }}>
        <View className="items-center" style={{ gap: Math.round(sizePx * DOT_GAP_RATIO) }}>
          <View className={barClass} style={{ width: barWidth, height: barWidth }} />
          <View className={barClass} style={{ width: barWidth, height: shortBar }} />
        </View>
        {tallerBars.map((height) => (
          <View className={barClass} key={height} style={{ width: barWidth, height }} />
        ))}
      </View>
    </View>
  );
}
