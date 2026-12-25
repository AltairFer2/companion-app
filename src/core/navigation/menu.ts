import { t } from '@/core/i18n';
import { resourcePath } from '@/modules';
import { products } from '@/modules/catalog';
import { SALE_PERMISSION, saleHistory, salesModule } from '@/modules/sales';
import { BUSINESS_EDIT_PERMISSION } from '@/core/settings';
import type { ModuleConfig } from '@/resources';
import type { AppShellEntry } from '@/ui';

export const HOME_ENTRY_KEY = 'home';
export const HOME_PATH = '/';
export const PROFILE_PATH = '/settings/profile';
export const BUSINESS_PATH = '/settings/business';
/** Productos es también el espacio donde se prepara una venta. */
export const SALE_PATH = resourcePath('catalog', products.key);
/** El historial de ventas, al que también se llega desde donde se vende. */
export const SALE_HISTORY_PATH = resourcePath(salesModule.key, saleHistory.key);

/**
 * Menú de la app: la entrada de inicio, un renglón por cada recurso que la
 * sesión puede ver y, al final, lo que cada quien ajusta: los datos del negocio
 * (si puede editarlos) y su perfil. Lo que no se puede ver no aparece. Productos
 * aparece también para quien solo puede vender: ahí se prepara la venta.
 */
export function buildMenu(
  modules: readonly ModuleConfig[],
  can: (permission: string) => boolean,
): AppShellEntry[] {
  const entries: AppShellEntry[] = [
    { key: HOME_ENTRY_KEY, label: t('home.menu'), icon: 'home-outline', href: HOME_PATH },
  ];
  for (const module of modules) {
    for (const resource of module.resources) {
      const href = resourcePath(module.key, resource.key);
      if (can(resource.permissions.view) || (href === SALE_PATH && can(SALE_PERMISSION))) {
        entries.push({
          key: `${module.key}/${resource.key}`,
          label: resource.title,
          icon: resource.icon,
          href,
        });
      }
    }
  }
  if (can(BUSINESS_EDIT_PERMISSION)) {
    entries.push({
      key: 'settings/business',
      label: t('business.menu'),
      icon: 'storefront-outline',
      href: BUSINESS_PATH,
    });
  }
  entries.push({
    key: 'settings/profile',
    label: t('profile.menu'),
    icon: 'account-circle-outline',
    href: PROFILE_PATH,
  });
  return entries;
}

/** Entrada del menú que corresponde a la ruta actual, aunque sea una subruta suya. */
export function activeEntryKey(entries: readonly AppShellEntry[], pathname: string): string {
  const match = entries.find(
    (entry) =>
      entry.href !== HOME_PATH &&
      (pathname === entry.href || pathname.startsWith(`${entry.href}/`)),
  );
  return match?.key ?? HOME_ENTRY_KEY;
}
