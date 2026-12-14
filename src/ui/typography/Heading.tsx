import type { ReactNode } from 'react';
import { Platform, Text as NativeText } from 'react-native';

import { cx } from '../internal/cx';
import { TEXT_ALIGN_CLASS, TEXT_TONE_CLASS } from './Text';
import type { TextAlign, TextTone } from './Text';

export type HeadingLevel = 1 | 2 | 3 | 4;

export interface HeadingProps {
  children: ReactNode;
  /** Nivel del encabezado dentro de la pantalla. El 1 es el título de la pantalla. */
  level?: HeadingLevel;
  tone?: TextTone;
  align?: TextAlign;
  numberOfLines?: number;
  testID?: string;
}

const LEVEL_CLASS: Record<HeadingLevel, string> = {
  1: 'text-3xl font-bold',
  2: 'text-2xl font-bold',
  3: 'text-xl font-semibold',
  4: 'text-lg font-semibold',
};

/** Encabezado. Los lectores de pantalla lo anuncian como título con su nivel. */
export function Heading({
  children,
  level = 2,
  tone = 'default',
  align = 'left',
  numberOfLines,
  testID,
}: HeadingProps) {
  // `aria-level` solo existe en web; en Android el nivel no se anuncia.
  const webLevelProps = Platform.OS === 'web' ? { 'aria-level': level } : undefined;

  return (
    <NativeText
      {...webLevelProps}
      className={cx(
        'font-sans',
        LEVEL_CLASS[level],
        TEXT_TONE_CLASS[tone],
        TEXT_ALIGN_CLASS[align],
      )}
      numberOfLines={numberOfLines}
      role="heading"
      testID={testID}
    >
      {children}
    </NativeText>
  );
}
