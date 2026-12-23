import type { ReactNode } from 'react';
import { useState } from 'react';
import { Modal as NativeModal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/core/i18n';

import { IconButton } from '../actions/IconButton';
import { BrandLogo } from '../brand/BrandLogo';
import { useBreakpoint } from '../hooks/useBreakpoint';
import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESSABLE_CLASS } from '../internal/interaction';
import { InsideShellContext } from '../internal/ShellContext';
import { Avatar } from '../media/Avatar';
import { Thumbnail } from '../media/Thumbnail';
import { Entrance } from '../motion/Entrance';
import { NeonDivider } from '../neon/NeonDivider';
import { Text } from '../typography/Text';

export interface AppShellEntry {
  key: string;
  label: string;
  icon?: IconName;
  /** Ruta de la entrada. El marco no navega: se la entrega a `onNavigate`. */
  href: string;
}

/** La persona con sesión abierta, para el pie del menú. */
export interface AppShellUser {
  name: string;
  /** Nombre de su rol en el negocio. */
  role: string;
  avatarUrl?: string | null;
  /** Icono de perfil elegido. Se usa cuando no hay foto. */
  avatarIcon?: IconName | null;
}

export interface AppShellProps {
  /** Nombre que encabeza el menú: la app o el negocio. */
  title: string;
  /** Entradas del menú, ya filtradas por quien llama. El marco dibuja todas las que recibe. */
  entries: readonly AppShellEntry[];
  /** `key` de la entrada que corresponde a la pantalla actual. */
  activeKey?: string;
  onNavigate: (entry: AppShellEntry) => void;
  /** La pantalla actual. */
  children: ReactNode;
  /** Controles de la barra superior, como el cambio de tema o el estado de sincronización. */
  headerActions?: ReactNode;
  /** Contenido al pie del menú, debajo de la persona; por ejemplo, el botón de salir. */
  menuFooter?: ReactNode;
  /** Logotipo del negocio. Sin él se muestra el isotipo de la app. */
  logoUrl?: string | null;
  /** Si se pasa, el pie del menú muestra su foto o icono, su nombre y su rol. */
  user?: AppShellUser;
  /** Si se pasa junto con `user`, su bloque se puede presionar para abrir el perfil. */
  onProfilePress?: () => void;
  testID?: string;
}

interface MenuLogoProps {
  title: string;
  logoUrl?: string | null;
}

function MenuLogo({ title, logoUrl }: MenuLogoProps) {
  return logoUrl ? (
    <Thumbnail accessibilityLabel={title} imageUrl={logoUrl} size="sm" />
  ) : (
    <BrandLogo size="md" variant="mark" />
  );
}

interface UserBlockProps {
  user: AppShellUser;
  onPress?: () => void;
}

function UserBlock({ user, onPress }: UserBlockProps) {
  const identity = (
    <>
      <Avatar icon={user.avatarIcon} imageUrl={user.avatarUrl} name={user.name} />
      <View className="flex-1">
        <Text numberOfLines={1} weight="semibold">
          {user.name}
        </Text>
        <Text numberOfLines={1} size="sm" tone="muted">
          {user.role}
        </Text>
      </View>
    </>
  );

  if (!onPress) {
    return <View className="flex-row items-center gap-3 px-2 py-1">{identity}</View>;
  }
  return (
    <Pressable
      accessibilityLabel={t('shell.openProfile', { name: user.name })}
      className={cx(
        'flex-row items-center gap-3 rounded-lg px-2 py-1 hover:bg-surface-muted active:bg-surface-pressed',
        PRESSABLE_CLASS,
      )}
      onPress={onPress}
      role="button"
    >
      {identity}
      <Icon name="chevron-right" tone="muted" />
    </Pressable>
  );
}

interface MenuProps {
  title: string;
  logoUrl?: string | null;
  entries: readonly AppShellEntry[];
  activeKey?: string;
  onSelect: (entry: AppShellEntry) => void;
  user?: AppShellUser;
  onProfilePress?: () => void;
  menuFooter?: ReactNode;
  /** Botón que acompaña al título. Lo usa el cajón para su botón de cerrar. */
  titleAction?: ReactNode;
}

function Menu({
  title,
  logoUrl,
  entries,
  activeKey,
  onSelect,
  user,
  onProfilePress,
  menuFooter,
  titleAction,
}: MenuProps) {
  const appName = t('app.name');

  return (
    <View accessibilityLabel={t('shell.navigation')} className="flex-1" role="navigation">
      <View className="min-h-16 flex-row items-center gap-3 py-2 pl-4 pr-2">
        <MenuLogo logoUrl={logoUrl} title={title} />
        <View className="flex-1">
          <Text numberOfLines={1} size="lg" weight="bold">
            {title}
          </Text>
          {title === appName ? null : (
            <Text numberOfLines={1} size="xs" tone="muted">
              {appName}
            </Text>
          )}
        </View>
        {titleAction}
      </View>
      {/* El tubo de neón del menú: la única animación continua del marco. */}
      <View className="px-4">
        <NeonDivider />
      </View>
      <ScrollView className="flex-1" contentContainerClassName="gap-1 p-3">
        {entries.map((entry) => {
          const isActive = entry.key === activeKey;
          return (
            <Pressable
              accessibilityLabel={entry.label}
              accessibilityState={{ selected: isActive }}
              className={cx(
                'min-h-touch flex-row items-center gap-3 rounded-lg px-3',
                PRESSABLE_CLASS,
                isActive
                  ? 'bg-primary-soft'
                  : 'hover:bg-surface-muted active:bg-surface-pressed web:hover:translate-x-0.5',
              )}
              key={entry.key}
              onPress={() => onSelect(entry)}
              role="link"
            >
              {isActive ? (
                <View className="absolute inset-y-2 left-0 w-1 rounded-full bg-neon web:shadow-neon web:motion-safe:animate-fade-in" />
              ) : null}
              {entry.icon ? (
                <Icon name={entry.icon} size="lg" tone={isActive ? 'primary' : 'muted'} />
              ) : null}
              <View className="shrink">
                <Text
                  numberOfLines={1}
                  tone={isActive ? 'primary' : 'default'}
                  weight={isActive ? 'semibold' : 'regular'}
                >
                  {entry.label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      {user || menuFooter ? (
        <View className="gap-2 border-t border-border p-3">
          {user ? <UserBlock onPress={onProfilePress} user={user} /> : null}
          {menuFooter}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Marco de la app. En expandido muestra el menú fijo a la izquierda; en
 * compacto, una barra superior con un botón que abre el menú como cajón.
 *
 * No decide permisos ni navega: dibuja las entradas que recibe y avisa cuál
 * se eligió.
 */
export function AppShell({
  title,
  entries,
  activeKey,
  onNavigate,
  children,
  headerActions,
  menuFooter,
  logoUrl,
  user,
  onProfilePress,
  testID,
}: AppShellProps) {
  const insets = useSafeAreaInsets();
  const isExpanded = useBreakpoint() === 'expanded';
  const [drawerOpen, setDrawerOpen] = useState(false);

  const closeDrawer = () => setDrawerOpen(false);
  const safeAreaStyle = {
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    paddingLeft: insets.left,
    paddingRight: insets.right,
  };
  const menuProps = { title, logoUrl, entries, activeKey, user, menuFooter };

  // Un solo árbol para los dos anchos: el contenido va siempre en el mismo lugar
  // y solo cambia lo que lo rodea. Con un árbol por ancho, React desmontaba la
  // pantalla al cruzar el punto de quiebre y el enrutador empezaba de nuevo en
  // Inicio.
  return (
    <View
      className={cx('flex-1 bg-background', isExpanded && 'flex-row')}
      style={safeAreaStyle}
      testID={testID}
    >
      {isExpanded ? (
        <View className="w-sidebar border-r border-border bg-surface">
          <Menu {...menuProps} onProfilePress={onProfilePress} onSelect={onNavigate} />
        </View>
      ) : null}
      <View className="flex-1">
        {isExpanded ? (
          headerActions ? (
            <View className="min-h-16 flex-row items-center justify-end gap-2 border-b border-border bg-surface px-8 py-2">
              {headerActions}
            </View>
          ) : null
        ) : (
          <View className="min-h-touch-lg flex-row items-center gap-2 border-b border-border bg-surface px-2 py-1">
            <IconButton
              accessibilityLabel={t('shell.openMenu')}
              icon="menu"
              onPress={() => setDrawerOpen(true)}
            />
            <View className="flex-1 flex-row items-center gap-2">
              <MenuLogo logoUrl={logoUrl} title={title} />
              <View className="shrink">
                <Text numberOfLines={1} size="lg" weight="bold">
                  {title}
                </Text>
              </View>
            </View>
            {headerActions}
          </View>
        )}
        <InsideShellContext.Provider value>
          <View className="flex-1">{children}</View>
        </InsideShellContext.Provider>
      </View>

      <NativeModal
        animationType="fade"
        onRequestClose={closeDrawer}
        statusBarTranslucent
        transparent
        visible={drawerOpen && !isExpanded}
      >
        <View className="flex-1 flex-row bg-overlay web:backdrop-blur-sm">
          <View
            accessibilityViewIsModal
            className="w-sidebar max-w-drawer border-r border-border bg-surface"
            style={safeAreaStyle}
          >
            <Entrance grow kind="slide">
              <Menu
                {...menuProps}
                onProfilePress={
                  onProfilePress &&
                  (() => {
                    closeDrawer();
                    onProfilePress();
                  })
                }
                onSelect={(entry) => {
                  closeDrawer();
                  onNavigate(entry);
                }}
                titleAction={
                  <IconButton
                    accessibilityLabel={t('shell.closeMenu')}
                    icon="close"
                    onPress={closeDrawer}
                  />
                }
              />
            </Entrance>
          </View>
          <Pressable
            accessibilityElementsHidden
            aria-hidden
            className="flex-1"
            importantForAccessibility="no"
            onPress={closeDrawer}
            tabIndex={-1}
          />
        </View>
      </NativeModal>
    </View>
  );
}
