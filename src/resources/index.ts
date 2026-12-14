/**
 * Pantallas genéricas. Un módulo nunca dibuja su lista ni su formulario:
 * escribe una configuración (`defineResource`) y estas pantallas hacen el resto.
 */
export { PAGE_SIZE, resourceKeys } from './data';
export {
  buildSchema,
  emptyValues,
  flattenFieldErrors,
  toFormValues,
  toRequestBody,
} from './formModel';
export type { FormValues } from './formModel';
export { ResourceDetailScreen } from './ResourceDetailScreen';
export type { ResourceDetailScreenProps } from './ResourceDetailScreen';
export { ResourceFormScreen } from './ResourceFormScreen';
export type { ResourceFormScreenProps } from './ResourceFormScreen';
export { ResourceListScreen } from './ResourceListScreen';
export type { ResourceListScreenProps } from './ResourceListScreen';
export { defineResource } from './types';
export type {
  ColumnConfig,
  ColumnContext,
  FieldConfig,
  FieldOption,
  ImageFieldConfig,
  ModuleConfig,
  OptionsSource,
  QuickCreateConfig,
  ResourceConfig,
  ResourcePermissions,
  ResourceRow,
} from './types';
