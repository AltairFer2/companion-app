import { Pressable, ScrollView, View } from 'react-native';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESSABLE_CLASS } from '../internal/interaction';
import { Text } from '../typography/Text';

export interface TabItem<Key extends string = string> {
  key: Key;
  label: string;
  icon?: IconName;
}

export interface TabsProps<Key extends string = string> {
  /** Nombre del grupo de pestañas para el lector de pantalla. */
  label: string;
  tabs: readonly TabItem<Key>[];
  activeKey: Key;
  onChange: (key: Key) => void;
  testID?: string;
}

/**
 * Pestañas para repartir una pantalla en secciones, como los ajustes. Solo
 * dibuja la barra: quien la usa decide qué contenido mostrar según `activeKey`.
 * Si no caben, la barra se desplaza de lado.
 */
export function Tabs<Key extends string = string>({
  label,
  tabs,
  activeKey,
  onChange,
  testID,
}: TabsProps<Key>) {
  return (
    <ScrollView
      accessibilityLabel={label}
      className="grow-0 border-b border-border"
      contentContainerClassName="gap-1"
      horizontal
      role="tablist"
      showsHorizontalScrollIndicator={false}
      testID={testID}
    >
      {tabs.map((tab) => {
        const isActive = tab.key === activeKey;
        const tone = isActive ? 'primary' : 'muted';
        return (
          <Pressable
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: isActive }}
            className={cx(
              'min-h-touch flex-row items-center justify-center gap-2 rounded-t-lg px-4',
              PRESSABLE_CLASS,
              !isActive && 'hover:bg-surface-muted active:bg-surface-pressed',
            )}
            key={tab.key}
            onPress={() => onChange(tab.key)}
            role="tab"
          >
            {tab.icon ? <Icon name={tab.icon} tone={tone} /> : null}
            <Text numberOfLines={1} tone={tone} weight={isActive ? 'semibold' : 'medium'}>
              {tab.label}
            </Text>
            {isActive ? (
              <View className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-neon web:shadow-neon-sm web:motion-safe:animate-fade-in" />
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
