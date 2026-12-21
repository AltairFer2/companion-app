import { useQueryClient } from '@tanstack/react-query';
import { Redirect, Slot, usePathname, useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';

import { useSession, useSessionStore } from '@/core/auth';
import { useCatalogs } from '@/core/catalogs';
import { getConfig } from '@/core/config';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import { usePermissions } from '@/core/permissions';
import { modules } from '@/modules';
import { profileIcon } from '@/core/settings';
import type { LocalResources } from '@/core/sync';
import { SyncProvider } from '@/core/sync';
import { resourceKeys } from '@/resources';
import { AppShell, Button, LoadingState, Screen, ThemeToggle } from '@/ui';

import { activeEntryKey, buildMenu, PROFILE_PATH } from './menu';

export const ACCESS_PATH = '/login';

/** Los recursos que viven en el dispositivo, con su ruta en la API. */
export const LOCAL_RESOURCES: LocalResources = modules.flatMap((module) =>
  module.resources.flatMap((resource) =>
    resource.local ? [[resource.path, resource.local] as const] : [],
  ),
);

/**
 * Pide los catálogos fijos al entrar, sin esperar a que una pantalla los use:
 * así las unidades ya quedaron guardadas si la app se abre después sin conexión.
 * Va dentro de `SyncProvider` para enterarse de que la conexión volvió: si la
 * petición falló por abrir sin red, se repite aunque la persona siga en Inicio.
 */
function PreloadCatalogs() {
  useCatalogs();
  return null;
}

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
  const queryClient = useQueryClient();
  const refreshLocal = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: resourceKeys.root }),
    [queryClient],
  );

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
      <SyncProvider
        dbName={`companion_${getConfig().env}`}
        onLocalChange={refreshLocal}
        resources={LOCAL_RESOURCES}
      >
        <PreloadCatalogs />
        <Slot />
      </SyncProvider>
    </AppShell>
  );
}
