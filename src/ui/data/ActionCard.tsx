import { Pressable, View } from 'react-native';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESS_SCALE_CLASS, PRESSABLE_CLASS } from '../internal/interaction';
import { Text } from '../typography/Text';

export interface ActionCardProps {
  title: string;
  /** Una línea que explica a dónde lleva la tarjeta. */
  description?: string;
  icon: IconName;
  onPress: () => void;
  /** Sustituye al título para el lector de pantalla. */
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * Tarjeta de acceso directo: icono, título y flecha. Al pasar el cursor se
 * enciende como un tubo de neón. Es la pieza de los tableros de inicio.
 */
export function ActionCard({
  title,
  description,
  icon,
  onPress,
  accessibilityLabel,
  testID,
}: ActionCardProps) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? title}
      className={cx(
        'min-h-touch-lg flex-row items-center gap-4 rounded-xl border border-border bg-surface p-4',
        PRESSABLE_CLASS,
        PRESS_SCALE_CLASS,
        'hover:border-neon hover:bg-surface-muted active:bg-surface-pressed web:hover:-translate-y-0.5 web:hover:shadow-neon',
      )}
      onPress={onPress}
      role="button"
      testID={testID}
    >
      <View className="h-12 w-12 items-center justify-center rounded-xl border border-primary/30 bg-primary-soft">
        <Icon name={icon} size="lg" tone="primary" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} size="lg" weight="semibold">
          {title}
        </Text>
        {description ? (
          <Text numberOfLines={2} size="sm" tone="muted">
            {description}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-right" tone="muted" />
    </Pressable>
  );
}
