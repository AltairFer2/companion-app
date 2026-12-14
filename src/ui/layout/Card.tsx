import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { cx } from '../internal/cx';
import { PRESSABLE_CLASS } from '../internal/interaction';
import { GAP_CLASS, PADDING_CLASS } from '../internal/spacing';
import type { Space } from '../types';
import { Heading } from '../typography/Heading';

export interface CardProps {
  children: ReactNode;
  title?: string;
  padding?: Space;
  gap?: Space;
  /** Si se pasa, toda la tarjeta se puede presionar. */
  onPress?: () => void;
  /** Lo que anuncia el lector de pantalla cuando la tarjeta es presionable. */
  accessibilityLabel?: string;
  testID?: string;
}

const CARD_CLASS = 'rounded-xl border border-border bg-surface';

/** Superficie que agrupa contenido relacionado. */
export function Card({
  children,
  title,
  padding = 'md',
  gap = 'sm',
  onPress,
  accessibilityLabel,
  testID,
}: CardProps) {
  const className = cx(CARD_CLASS, PADDING_CLASS[padding], GAP_CLASS[gap]);
  const content = (
    <>
      {title ? <Heading level={3}>{title}</Heading> : null}
      {children}
    </>
  );

  if (!onPress) {
    return (
      <View className={className} testID={testID}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? title}
      className={cx(
        className,
        PRESSABLE_CLASS,
        'hover:border-primary hover:bg-surface-muted active:bg-surface-pressed web:hover:shadow-neon-sm',
      )}
      onPress={onPress}
      role="button"
      testID={testID}
    >
      {content}
    </Pressable>
  );
}
