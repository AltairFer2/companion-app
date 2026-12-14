import type { Catalogs } from '@/core/api';
import type { IconName, ImageFieldShape, Tone } from '@/ui';

/** Valor que puede guardar un campo de selección. */
export type OptionValue = string | number;

export interface FieldOption {
  value: OptionValue;
  label: string;
}

/** De dónde salen las opciones de un campo de selección. */
export type OptionsSource =
  /** Un catálogo fijo de la API (`/catalogs/`), por su nombre: `units`, `tax_types`… */
  | { kind: 'catalog'; name: string }
  /** Los registros activos de otro recurso del negocio, por su ruta: `/categories/`. */
  | { kind: 'resource'; path: string };

interface BaseField {
  /** Nombre del campo en la API. */
  name: string;
  label: string;
  required?: boolean;
  helpText?: string;
}

export interface TextFieldConfig extends BaseField {
  type: 'text' | 'multiline' | 'email' | 'phone';
  maxLength?: number;
}

export interface NumberFieldConfig extends BaseField {
  /**
   * `integer` viaja como número. `decimal` viaja como texto con decimales
   * fijos, que es como la API maneja el dinero y las tasas.
   */
  type: 'integer' | 'decimal';
  decimals?: number;
  min?: number;
  max?: number;
  prefix?: string;
  suffix?: string;
}

export interface SwitchFieldConfig extends BaseField {
  type: 'switch';
}

/**
 * Deja crear una opción sin salir del formulario, con solo su nombre: una
 * categoría mientras se captura el producto. Solo aplica a opciones que salen
 * de otro recurso (`kind: 'resource'`).
 */
export interface QuickCreateConfig {
  /** Texto del botón y título de la ventana: «Nueva categoría». */
  label: string;
  /** Permiso que pide crear la opción. Sin él, el botón no aparece. */
  permission: string;
  /** Largo máximo del nombre, el mismo que valida la API. */
  maxLength?: number;
}

export interface SelectFieldConfig extends BaseField {
  type: 'select';
  options: OptionsSource;
  quickCreate?: QuickCreateConfig;
}

export interface MultiSelectFieldConfig extends BaseField {
  type: 'multiselect';
  options: OptionsSource;
}

/** Una imagen que se sube a la API; el campo guarda su ruta. */
export interface ImageFieldConfig extends BaseField {
  type: 'image';
  /** Forma de la vista previa. Cuadrada si no se indica. */
  shape?: ImageFieldShape;
}

/** Campos que caben en un renglón de una lista anidada. */
export type SimpleFieldConfig =
  TextFieldConfig | NumberFieldConfig | SwitchFieldConfig | SelectFieldConfig;

/** Lista de renglones dentro del formulario, como las variantes de un producto. */
export interface RowsFieldConfig extends BaseField {
  type: 'rows';
  fields: SimpleFieldConfig[];
  /** Renglones que debe tener como mínimo. */
  minRows?: number;
  addLabel: string;
  rowLabel: string;
}

export type FieldConfig =
  SimpleFieldConfig | MultiSelectFieldConfig | RowsFieldConfig | ImageFieldConfig;

/** Lo que una columna necesita además de la fila para mostrar su valor. */
export interface ColumnContext {
  catalogs: Catalogs | undefined;
}

export interface ColumnConfig<Row> {
  key: string;
  title: string;
  value: (row: Row, context: ColumnContext) => string;
  /**
   * Ruta de la imagen de la fila. Si se declara, la columna muestra su
   * miniatura en vez de texto y `value` la describe para el lector de pantalla.
   */
  image?: (row: Row) => string | null | undefined;
  /** Si devuelve un tono, el valor se muestra como etiqueta de color. */
  tone?: (row: Row) => Tone;
  align?: 'left' | 'right';
  /** Se oculta en teléfono para que la fila no se sature. */
  hideOnCompact?: boolean;
}

/** Permisos que pide cada acción. Sin la clave, la acción no existe para el recurso. */
export interface ResourcePermissions {
  view: string;
  create?: string;
  update?: string;
  deactivate?: string;
}

/** Fila mínima de cualquier recurso de la API. */
export interface ResourceRow {
  id?: string;
  version?: number;
}

/**
 * Todo lo que distingue a un recurso: los módulos solo escriben esto. Las
 * pantallas genéricas hacen el resto.
 */
export interface ResourceConfig<Row extends ResourceRow = ResourceRow> {
  /** Segmento de la ruta en la app: `products`. */
  key: string;
  /** Ruta en la API, con diagonales: `/products/`. */
  path: string;
  icon: IconName;
  /** Nombre en plural, para el menú y el título de la lista. */
  title: string;
  /** Nombre en singular y minúsculas, para los mensajes: «producto». */
  singular: string;
  permissions: ResourcePermissions;
  columns: ColumnConfig<Row>[];
  fields: FieldConfig[];
  /** Cómo se nombra una fila en los avisos: «¿Inactivar Cuaderno?». */
  describe: (row: Row) => string;
  /** Texto de ayuda del buscador. Sin él, la lista no ofrece búsqueda. */
  searchPlaceholder?: string;
}

/** Un módulo de la app: un grupo de recursos en el menú. */
export interface ModuleConfig {
  /** Segmento de la ruta en la app: `catalog`. */
  key: string;
  label: string;
  // Cada recurso trae su propio tipo de fila; el registro los guarda sin distinguirlos.
  resources: ResourceConfig<any>[];
}

/** Lo que un módulo escribe para declarar un recurso, con su tipo de fila. */
export function defineResource<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
): ResourceConfig<Row> {
  return config;
}
