import type { ReactNode } from 'react';
import { useCallback } from 'react';

import type { SessionSummary } from '@/core/api';
import { useSessionSummary } from '@/core/auth';

/**
 * ¿La sesión tiene este permiso? Las claves vienen de la API en español,
 * por ejemplo `catalogo.producto.inactivar`. Sin sesión no hay permiso alguno.
 */
export function hasPermission(summary: SessionSummary | null, permission: string): boolean {
  return summary !== null && summary.permissions.includes(permission);
}

/** Devuelve una función para preguntar por cualquier permiso de la sesión actual. */
export function usePermissions(): (permission: string) => boolean {
  const summary = useSessionSummary();
  return useCallback((permission: string) => hasPermission(summary, permission), [summary]);
}

/** `true` si la sesión actual tiene el permiso. */
export function useCan(permission: string): boolean {
  return usePermissions()(permission);
}

export interface CanProps {
  permission: string;
  children: ReactNode;
  /** Qué mostrar sin permiso. Por omisión, nada: un botón sin permiso no se muestra. */
  fallback?: ReactNode;
}

/** Muestra su contenido solo a quien tiene el permiso. */
export function Can({ permission, children, fallback = null }: CanProps) {
  return useCan(permission) ? children : fallback;
}
