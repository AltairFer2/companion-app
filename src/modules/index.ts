import type { ModuleConfig, ResourceConfig } from '@/resources';

import { catalogModule } from './catalog';
import { customersModule } from './customers';
import { financeModule } from './finance';
import { messagingModule } from './messaging';
import { salesModule } from './sales';

/**
 * Registro de módulos, en el orden en que aparecen en el menú. Agregar un
 * módulo es escribir su configuración y sumarlo aquí: no lleva pantallas propias.
 */
export const modules: readonly ModuleConfig[] = [
  catalogModule,
  customersModule,
  financeModule,
  salesModule,
  messagingModule,
];

export interface ResolvedResource {
  module: ModuleConfig;
  resource: ResourceConfig;
  /** Ruta de la lista del recurso en la app: `/catalog/products`. */
  basePath: string;
}

export function resourcePath(moduleKey: string, resourceKey: string): string {
  return `/${moduleKey}/${resourceKey}`;
}

/** Busca un recurso por los segmentos de su ruta. */
export function findResource(
  moduleKey: string | undefined,
  resourceKey: string | undefined,
  registry: readonly ModuleConfig[] = modules,
): ResolvedResource | undefined {
  const module = registry.find((candidate) => candidate.key === moduleKey);
  const resource = module?.resources.find((candidate) => candidate.key === resourceKey);
  if (!module || !resource) {
    return undefined;
  }
  return { module, resource, basePath: resourcePath(module.key, resource.key) };
}
