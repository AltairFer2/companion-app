/**
 * Pantallas genéricas. Un módulo nunca dibuja su lista ni su formulario:
 * escribe una configuración (`defineResource`) y estas pantallas hacen el resto.
 */
export { PAGE_SIZE, resourceKeys, useFieldOptions, useResourceList, useResourceRow } from './data';
export {
  apiDateToTyped,
  buildSchema,
  emptyValues,
  flattenFieldErrors,
  toFormValues,
  toRequestBody,
  typedDateToApi,
} from './formModel';
export type { FormValues } from './formModel';
export { ResourceDetailScreen } from './ResourceDetailScreen';
export type { ResourceDetailScreenProps } from './ResourceDetailScreen';
export { ResourceFormScreen } from './ResourceFormScreen';
export type { ResourceFormScreenProps } from './ResourceFormScreen';
export { IMPORT_ACCEPT, ResourceImportScreen } from './ResourceImportScreen';
export type { ResourceImportScreenProps } from './ResourceImportScreen';
export { ResourceInlineEdit } from './ResourceInlineEdit';
export type { ResourceInlineEditProps } from './ResourceInlineEdit';
export { INITIAL_LIST_VIEW, ResourceListScreen } from './ResourceListScreen';
export type { ListSelection, ListView, ResourceListScreenProps } from './ResourceListScreen';
export { ResourceSingleScreen } from './ResourceSingleScreen';
export type { ResourceSingleScreenProps } from './ResourceSingleScreen';
export { defineRelated, defineResource, defineSection, defineSummary } from './types';
export { useDebounced } from './useDebounced';
export type {
  ColumnConfig,
  ColumnContext,
  DateFieldConfig,
  DetailSectionConfig,
  DetailSummaryConfig,
  FormSuggestConfig,
  ListFilterConfig,
  RelatedListConfig,
  ResourceLinkConfig,
  TileConfig,
  FieldConfig,
  FieldOption,
  FormPreviewConfig,
  ImageFieldConfig,
  ModuleConfig,
  OptionsSource,
  QuickCreateConfig,
  ResourceActionConfig,
  ResourceConfig,
  ResourceDocumentConfig,
  ResourcePermissions,
  ResourceRow,
  VisibleWhen,
} from './types';
