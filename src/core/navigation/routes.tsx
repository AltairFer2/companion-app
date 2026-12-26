import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { useSession } from '@/core/auth';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import type { ResolvedResource } from '@/modules';
import { findResource } from '@/modules';
import { SALE_PERMISSION, saleHistory, SaleScreen } from '@/modules/sales';
import {
  BUSINESS_EDIT_PERMISSION,
  BusinessScreen,
  ProfileScreen,
  useSaleMode,
} from '@/core/settings';
import {
  ResourceDetailScreen,
  ResourceFormScreen,
  ResourceImportScreen,
  ResourceListScreen,
  ResourceSingleScreen,
} from '@/resources';
import { EmptyState, LoadingState, Screen } from '@/ui';

import { AccessScreen } from './AccessScreen';
import { useEntry } from './entry';
import { HomeScreen } from './HomeScreen';
import { HOME_PATH, SALE_HISTORY_PATH, SALE_PATH } from './menu';

type ResourceParams = { module?: string; resource?: string; id?: string };

function NotAvailable() {
  return (
    <Screen>
      <EmptyState
        description={t('navigation.notAvailableDescription')}
        icon="lock-outline"
        title={t('navigation.notAvailableTitle')}
      />
    </Screen>
  );
}

/** A dónde entra la persona al abrir la app: todavía no se sabe, a vender o a Inicio. */
type Opening = 'pending' | 'sale' | 'home';

/**
 * `/`: Inicio. Al abrir la app o iniciar sesión, quien vende de la forma rápida
 * entra directo a Productos, que es donde vende. Se decide una sola vez: el
 * menú no cambia e Inicio sigue a un toque. La forma de vender es una
 * preferencia del equipo y no concede nada: sin el permiso de vender, se entra
 * a Inicio.
 */
export function HomeRoute() {
  const can = usePermissions();
  const { mode, ready } = useSaleMode();
  const { entered, markEntered } = useEntry();
  // Lo decidido vale mientras esta pantalla siga montada: marcar la entrada no la cambia.
  const [decided, setDecided] = useState<Opening>(entered ? 'home' : 'pending');
  let opening = decided;
  if (decided === 'pending' && ready) {
    opening = mode === 'quick' && can(SALE_PERMISSION) ? 'sale' : 'home';
    setDecided(opening);
  }
  const settled = opening !== 'pending';

  useEffect(() => {
    if (settled) {
      markEntered();
    }
  }, [settled, markEntered]);

  if (opening === 'pending') {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }
  return opening === 'sale' ? <Redirect href={SALE_PATH} /> : <HomeScreen />;
}

/**
 * Resuelve el recurso de la ruta y comprueba el permiso que pide la pantalla.
 * Una dirección escrita a mano no salta los permisos: la API también los exige.
 */
function useRouteResource(permission: 'view' | 'create' | 'update'): {
  resolved: ResolvedResource;
  id: string | undefined;
  /** El resto de la dirección: `?customer_id=…` llena ese campo al crear. */
  params: Record<string, string>;
} | null {
  const params = useLocalSearchParams<ResourceParams & Record<string, string>>();
  const can = usePermissions();
  const resolved = findResource(params.module, params.resource);
  const required = resolved?.resource.permissions[permission];
  if (!resolved || required === undefined || !can(required)) {
    return null;
  }
  const { module: _module, resource: _resource, id, ...rest } = params;
  return { resolved, id, params: rest };
}

/**
 * `/[module]/[resource]`: la lista del recurso. La de productos es, para quien
 * puede vender, el espacio donde prepara la venta. La de un recurso con un solo
 * registro es su formulario.
 */
export function ResourceListRoute() {
  const params = useLocalSearchParams<ResourceParams>();
  const router = useRouter();
  const can = usePermissions();
  const route = useRouteResource('view');
  if (can(SALE_PERMISSION) && `/${params.module}/${params.resource}` === SALE_PATH) {
    return (
      <SaleScreen
        basePath={SALE_PATH}
        onOpenHistory={
          can(saleHistory.permissions.view) ? () => router.push(SALE_HISTORY_PATH) : undefined
        }
      />
    );
  }
  if (!route) {
    return <NotAvailable />;
  }
  const { resource, basePath } = route.resolved;
  if (resource.single) {
    return <ResourceSingleScreen backPath={HOME_PATH} config={resource} key={basePath} />;
  }
  return <ResourceListScreen basePath={basePath} config={resource} key={basePath} />;
}

/** `/[module]/[resource]/new`: formulario de un registro nuevo. */
export function ResourceCreateRoute() {
  const route = useRouteResource('create');
  if (!route) {
    return <NotAvailable />;
  }
  const { resource, basePath } = route.resolved;
  return <ResourceFormScreen basePath={basePath} config={resource} initialValues={route.params} />;
}

/** `/[module]/[resource]/import`: traer registros de un archivo, si el recurso lo permite. */
export function ResourceImportRoute() {
  const route = useRouteResource('create');
  if (!route?.resolved.resource.importable) {
    return <NotAvailable />;
  }
  const { resource, basePath } = route.resolved;
  return <ResourceImportScreen basePath={basePath} config={resource} />;
}

/** `/[module]/[resource]/[id]`: detalle de un registro. */
export function ResourceDetailRoute() {
  const route = useRouteResource('view');
  if (!route?.id) {
    return <NotAvailable />;
  }
  const { resource, basePath } = route.resolved;
  return <ResourceDetailScreen basePath={basePath} config={resource} id={route.id} />;
}

/** `/[module]/[resource]/[id]/edit`: formulario de un registro existente. */
export function ResourceEditRoute() {
  const route = useRouteResource('update');
  if (!route?.id) {
    return <NotAvailable />;
  }
  const { resource, basePath } = route.resolved;
  return <ResourceFormScreen basePath={basePath} config={resource} id={route.id} />;
}

/** `/settings/profile`: el perfil de quien tiene la sesión. No pide permiso: es suyo. */
export function ProfileRoute() {
  return <ProfileScreen />;
}

/** `/settings/business`: los datos del negocio, para quien puede editarlos. */
export function BusinessRoute() {
  const can = usePermissions();
  if (!can(BUSINESS_EDIT_PERMISSION)) {
    return <NotAvailable />;
  }
  return <BusinessScreen basePath={HOME_PATH} />;
}

/** `/sales/pos`: la dirección que tuvo la venta. Lleva a Productos a quien puede vender. */
export function SaleRoute() {
  const can = usePermissions();
  if (!can(SALE_PERMISSION)) {
    return <NotAvailable />;
  }
  return <Redirect href={SALE_PATH} />;
}

/** `/login`: la puerta de entrada. Con sesión abierta manda al inicio. */
export function AccessRoute() {
  const session = useSession();
  if (session.status === 'signedIn') {
    return <Redirect href={HOME_PATH} />;
  }
  return <AccessScreen />;
}
