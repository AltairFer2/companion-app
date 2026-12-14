import { Platform, Text as NativeText, View } from 'react-native';

import { t } from '@/core/i18n';

import { cx } from '../internal/cx';
import type { HeadingLevel } from '../typography/Heading';
import { BrandMark } from './BrandMark';

export type BrandLogoSize = 'sm' | 'md' | 'lg' | 'xl';
export type BrandLogoVariant = 'full' | 'mark';

export interface BrandLogoProps {
  size?: BrandLogoSize;
  /** `full` es el isotipo con el nombre; `mark` es solo el isotipo. */
  variant?: BrandLogoVariant;
  /**
   * Si se pasa, el nombre se anuncia como encabezado de ese nivel. Úsalo cuando
   * el logotipo hace de título de la pantalla, como en el inicio de sesión.
   */
  headingLevel?: HeadingLevel;
  testID?: string;
}

const MARK_SIZE_PX: Record<BrandLogoSize, number> = {
  sm: 28,
  md: 36,
  lg: 48,
  xl: 72,
};

const NAME_SIZE_CLASS: Record<BrandLogoSize, string> = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-2xl',
  xl: 'text-3xl',
};

const GAP_CLASS: Record<BrandLogoSize, string> = {
  sm: 'gap-2',
  md: 'gap-2',
  lg: 'gap-3',
  xl: 'gap-4',
};

/** Logotipo de Companion Mitsu: el isotipo y, si se pide, el nombre. */
export function BrandLogo({ size = 'md', variant = 'full', headingLevel, testID }: BrandLogoProps) {
  const name = t('app.name');

  if (variant === 'mark') {
    return (
      <View accessibilityLabel={name} accessible role="img" testID={testID}>
        <BrandMark sizePx={MARK_SIZE_PX[size]} />
      </View>
    );
  }

  // `aria-level` solo existe en web; en Android el nivel no se anuncia.
  const headingProps =
    headingLevel === undefined
      ? undefined
      : {
          role: 'heading' as const,
          ...(Platform.OS === 'web' ? { 'aria-level': headingLevel } : undefined),
        };
  const nameLead = `${t('brand.nameLead')} `;

  return (
    <View className={cx('flex-row items-center', GAP_CLASS[size])} testID={testID}>
      <View accessibilityElementsHidden aria-hidden importantForAccessibility="no-hide-descendants">
        <BrandMark sizePx={MARK_SIZE_PX[size]} />
      </View>
      <NativeText
        {...headingProps}
        accessibilityLabel={name}
        className={cx('font-sans font-bold tracking-tight text-text', NAME_SIZE_CLASS[size])}
        numberOfLines={1}
      >
        {nameLead}
        <NativeText className="text-primary">{t('brand.nameAccent')}</NativeText>
      </NativeText>
    </View>
  );
}
