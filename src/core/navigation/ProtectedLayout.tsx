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
import { SaleProvider } from '@/modules/sales';
import { profileIcon } from '@/core/settings';
import type { LocalResources } from '@/core/sync';
import { LeaveGuardProvider, SyncProvider, useLeaveGuard } from '@/core/sync';
import { resourceKeys } from '@/resources';
import { AppShell, Button, LoadingState, Screen, ThemeToggle } from '@/ui';

import { EntryProvider } from './entry';
import { activeEntryKey, buildMenu, PROFILE_PATH } from './menu';

export const ACCESS_PATH = '/login';

/**
 * Los recursos que viven en el dispositivo, con su ruta en la API, y las tablas
 * que un módulo solo lee, que no tienen ruta: van con el nombre de la tabla.
 */
export const LOCAL_RESOURCES: LocalResources = modules.flatMap((module) => [
  ...module.resources.flatMap((resource) =>
    resource.local ? [[resource.path, resource.local] as const] : [],
  ),
  ...(module.localTables ?? []).map((local) => [local.table, local] as const),
]);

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

/** Cierra la sesión. Si la base tiene cambios sin subir, antes pregunta qué hacer con ellos. */
function SignOutButton() {
  const store = useSessionStore();
  const leave = useLeaveGuard();
  return (
    <Button
      icon="logout"
      label={t('auth.signOut')}
      onPress={() => leave('signOut', () => void store.signOut())}
      variant="ghost"
    />
  );
}

/**
 * Marco de las pantallas con sesión: menú según permisos, negocio y persona.
 * Sin sesión manda al inicio de sesión.
 */
export function ProtectedLayout() {
  const session = useSession();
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

  // La venta en curso vive por encima del marco: no se pierde al ir de una
  // pantalla a otra ni al girar el dispositivo, que cambia el marco de tamaño.
  return (
    <SaleProvider>
      <LeaveGuardProvider>
        <AppShell
          activeKey={activeEntryKey(entries, pathname)}
          entries={entries}
          headerActions={<ThemeToggle />}
          logoUrl={mediaUrl(business.logo_url)}
          menuFooter={<SignOutButton />}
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
            <EntryProvider>
              <Slot />
            </EntryProvider>
          </SyncProvider>
        </AppShell>
      </LeaveGuardProvider>
    </SaleProvider>
  );
}
