import { Redirect, Slot, usePathname, useRouter } from 'expo-router';
import { useMemo } from 'react';

import { useSession, useSessionStore } from '@/core/auth';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import { usePermissions } from '@/core/permissions';
import { modules } from '@/modules';
import { profileIcon } from '@/core/settings';
import { AppShell, Button, LoadingState, Screen, ThemeToggle } from '@/ui';

import { activeEntryKey, buildMenu, PROFILE_PATH } from './menu';

export const ACCESS_PATH = '/login';

/**
 * Marco de las pantallas con sesión: menú según permisos, negocio y persona.
 * Sin sesión manda al inicio de sesión.
 */
export function ProtectedLayout() {
  const session = useSession();
  const store = useSessionStore();
  const router = useRouter();
  const pathname = usePathname();
  const can = usePermissions();
  const mediaUrl = useMediaUrl();
  const entries = useMemo(() => buildMenu(modules, can), [can]);

  if (session.status === 'restoring') {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  if (session.status !== 'signedIn') {
    return <Redirect href={ACCESS_PATH} />;
  }

  const { user, business, role } = session.summary;

  return (
    <AppShell
      activeKey={activeEntryKey(entries, pathname)}
      entries={entries}
      headerActions={<ThemeToggle />}
      logoUrl={mediaUrl(business.logo_url)}
      menuFooter={
        <Button
          icon="logout"
          label={t('auth.signOut')}
          onPress={() => void store.signOut()}
          variant="ghost"
        />
      }
      onNavigate={(entry) => router.push(entry.href)}
      onProfilePress={() => router.push(PROFILE_PATH)}
      title={business.name}
      user={{
        name: user.name,
        role: role.name,
        avatarUrl: mediaUrl(user.photo_url),
        avatarIcon: profileIcon(user.icon),
      }}
    >
      <Slot />
    </AppShell>
  );
}
