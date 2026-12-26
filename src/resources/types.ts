import type { Catalogs } from '@/core/api';
import type { LocalTable } from '@/core/sync';
import type { IconName, ImageFieldShape, Tone } from '@/ui';

/** Valor que puede guardar un campo de selección. */
export type OptionValue = string | number;

export interface FieldOption {
  value: OptionValue;
  label: string;
}

/** De dónde salen las opciones de un campo de selección. */
export type OptionsSource =
  /**
   * Un catálogo fijo de la API (`/catalogs/`), por su nombre: `units`, `tax_types`…
   * `exclude` quita las filas que no aplican al campo, por su id.
   */
  | { kind: 'catalog'; name: string; exclude?: readonly number[] }
  /**
   * Los registros activos de otro recurso del negocio, por su ruta: `/categories/`.
   * `query` filtra en la API: `{credit_enabled: 'true'}`.
   */
  | { kind: 'resource'; path: string; query?: Readonly<Record<string, string>> }
  /** Opciones que ya se conocen, como las que entrega la API al revisar una importación. */
  | { kind: 'static'; options: readonly FieldOption[] };

/** El campo aparece solo cuando otro campo del formulario tiene cierto valor. */
export interface VisibleWhen {
  field: string;
  equals: OptionValue | boolean;
}

interface BaseField {
  /** Nombre del campo en la API. */
  name: string;
  label: string;
  /** Con `visibleWhen`, solo es obligatorio mientras se ve. */
  required?: boolean;
  helpText?: string;
  /** Permiso que pide cambiar el campo. Sin él, el formulario ni lo muestra ni lo envía. */
  permission?: string;
  /** Solo en campos de primer nivel. Oculto, el campo no se valida ni se envía. */
  visibleWhen?: VisibleWhen;
}

export interface TextFieldConfig extends BaseField {
  type: 'text' | 'multiline' | 'email' | 'phone';
  maxLength?: number;
  /** En un `multiline`, un recuadro alto para textos largos. */
  tall?: boolean;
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
  /**
   * Campo de ayuda que no viaja a la API, como la ganancia de un producto. Al
   * editar, su valor se calcula del registro.
   */
  virtual?: { initial: (row: Readonly<Record<string, unknown>>) => number | null };
  /**
   * Al cambiar el campo, recalcula otros de su grupo (su renglón o el
   * formulario): con el costo y la ganancia se llena el precio.
   */
  recalculate?: (group: Readonly<Record<string, unknown>>) => Record<string, unknown>;
}

export interface SwitchFieldConfig extends BaseField {
  type: 'switch';
}

/** Una fecha sin hora. Se captura como dd/mm/aaaa y viaja como aaaa-mm-dd. */
export interface DateFieldConfig extends BaseField {
  type: 'date';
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
  /** Opción ya elegida en un registro nuevo, para no pedir lo que casi siempre es igual. */
  defaultValue?: OptionValue;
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
  TextFieldConfig | NumberFieldConfig | SwitchFieldConfig | SelectFieldConfig | DateFieldConfig;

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
  /**
   * Solo entre los datos del detalle: si devuelve `false`, el dato no se
   * muestra para ese registro, como el motivo de una venta que no se canceló.
   */
  visible?: (row: Row) => boolean;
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

/**
 * Lo que da de alta una operación en otra ruta, en vez de cambiar el registro:
 * reenviar un ticket crea un envío. Va a `POST {path}` con un identificador que
 * nace con la ventana, así que repetirla no lo crea dos veces.
 */
export interface ActionCreation {
  path: string;
  /** El cuerpo, a partir del id del registro del detalle. */
  body: (id: string) => Readonly<Record<string, unknown>>;
  /** Tabla del dispositivo a la que baja lo creado. */
  table: string;
}

/**
 * Una operación sobre un registro, con su propio formulario: «Registrar abono».
 * Se envía a `POST {path}{id}/{key}/`, siempre a la API. En un recurso que vive
 * en el dispositivo el detalle se ve sin conexión: ahí la operación sale
 * deshabilitada con su motivo, y al ejecutarla se espera, con un tope, a que la
 * sincronización baje el registro ya cambiado.
 */
export interface ResourceActionConfig<Row> {
  key: string;
  label: string;
  icon: IconName;
  permission: string;
  /** Si devuelve `false`, no se ofrece para ese registro: un crédito liquidado ya no se abona. */
  available?: (row: Row) => boolean;
  /** Lo que se pide antes de ejecutarla. */
  fields: FieldConfig[];
  /** Lo que se lee antes de confirmarla. */
  message?: string;
  /** Si se declara, la operación da de alta esto en lugar de ir a `{path}{id}/{key}/`. */
  creates?: ActionCreation;
  /** Aviso al terminar. */
  doneMessage: string;
  /** `danger` para lo que no tiene vuelta atrás, como cancelar. */
  variant?: 'primary' | 'danger';
}

/** Una lista de solo lectura dentro del detalle: el calendario de pagos de un crédito. */
export interface DetailSectionConfig<Row, Item = any> {
  key: string;
  title: string;
  items: (row: Row) => readonly Item[];
  itemKey: (item: Item) => string;
  columns: ColumnConfig<Item>[];
  /** Lo que se lee cuando la lista está vacía. Puede depender del registro. */
  emptyText: string | ((row: Row) => string);
  /** Permiso para ver la sección, si no basta con el de ver el registro. */
  permission?: string;
}

/**
 * Sugerencias que la API calcula mientras se captura: `GET {path}?{query(values)}`.
 * Un campo de selección vacío ofrece la opción sugerida; uno de texto, palabras
 * para armar su valor.
 */
export interface FormSuggestConfig {
  path: string;
  /** Con `null` no se pide nada: todavía no hay de qué sugerir. */
  query: (values: Readonly<Record<string, unknown>>) => Readonly<Record<string, string>> | null;
  /** Lo sugerido para cada campo. Los de un renglón se nombran `variants.name`. */
  fields: (response: any) => Readonly<Record<string, unknown>>;
}

/** Cómo se ve cada registro cuando la lista se muestra como mosaicos. */
export interface TileConfig<Row> {
  subtitle?: (row: Row) => string;
  /** Línea pequeña sobre el título, como la marca de un producto. */
  overline?: (row: Row) => string | undefined;
  /** Línea pequeña bajo el título, como las presentaciones de un producto. */
  detail?: (row: Row) => string | undefined;
  image: (row: Row) => string | null | undefined;
  /** Icono del arte que se genera cuando no hay foto. */
  icon: (row: Row) => IconName;
  /** Lo que decide el color del arte, como la categoría. */
  colorSeed: (row: Row) => string;
}

/** Un filtro de la lista: opciones que reducen lo que se ve, como la categoría. */
export interface ListFilterConfig {
  /** Parámetro de la API: `category`. */
  param: string;
  label: string;
  options: OptionsSource;
  /**
   * Lo que pide cada opción cuando no es el valor de un solo parámetro: un
   * estado que para unas opciones es una columna y para otras si ya subió.
   */
  query?: (value: string) => Readonly<Record<string, string>>;
}

/** Registros de otro recurso ligados a este, como los créditos de un cliente. */
export interface RelatedListConfig<Row, Item = any> {
  key: string;
  title: string;
  permission: string;
  path: string;
  query: (row: Row) => Readonly<Record<string, string>>;
  itemKey: (item: Item) => string;
  columns: ColumnConfig<Item>[];
  emptyText: string;
  /** Ruta de la app que abre un renglón. */
  href?: (item: Item) => string;
}

/** Un botón del detalle que lleva a otra pantalla, como «Dar crédito» desde el cliente. */
export interface ResourceLinkConfig<Row> {
  key: string;
  label: string;
  icon: IconName;
  permission: string;
  href: (row: Row) => string;
  available?: (row: Row) => boolean;
}

/**
 * Datos que la API calcula del registro en otra ruta, como el consumo de un
 * cliente: `GET {path}?{query(row)}`. Se muestran como etiqueta y valor.
 */
export interface DetailSummaryConfig<Row, Summary = any> {
  key: string;
  title: string;
  permission: string;
  path: string;
  query: (row: Row) => Readonly<Record<string, string>>;
  items: ColumnConfig<Summary>[];
}

/** Texto que la API arma de un registro, como su ticket: `GET {path}{id}/{key}/` → `{text}`. */
export interface ResourceDocumentConfig {
  key: string;
  label: string;
  icon: IconName;
}

/**
 * Vista previa de lo que se está capturando, sin guardarlo: `POST {path}` con los
 * campos indicados → `{text}`.
 */
export interface FormPreviewConfig {
  path: string;
  label: string;
  icon: IconName;
  /** Nombres de los campos del formulario que se mandan. */
  fields: readonly string[];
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
  /** Con él, la lista se muestra como mosaicos en vez de tabla. */
  tiles?: TileConfig<Row>;
  /** Filtro de la lista, como la categoría de los productos. */
  filter?: ListFilterConfig;
  /**
   * El negocio tiene un solo registro y lo crea la API, como la plantilla del
   * ticket: el menú abre directo su formulario. Se ve y se edita con conexión.
   */
  single?: boolean;
  /** El formulario ofrece ver cómo queda lo capturado antes de guardarlo. */
  preview?: FormPreviewConfig;
  /** Sugerencias de la API mientras se captura el formulario. */
  suggest?: FormSuggestConfig;
  /**
   * La lista ofrece traer registros de un archivo de Excel o CSV, por ejemplo
   * exportado de otro sistema (`POST {path}import/`). Pide el permiso de crear.
   */
  importable?: boolean;
  /**
   * Lo que el detalle muestra del registro, como etiqueta y valor. Sin ellos,
   * muestra los campos del formulario: sirven cuando hay datos que calcula la API.
   */
  details?: ColumnConfig<Row>[];
  /** Resúmenes que la API calcula en otra ruta, debajo del detalle. */
  summaries?: DetailSummaryConfig<Row>[];
  /** Listas de solo lectura debajo del detalle. */
  sections?: DetailSectionConfig<Row>[];
  /** Registros de otros recursos ligados a este, debajo del detalle. */
  related?: RelatedListConfig<Row>[];
  /** Botones del detalle que llevan a otras pantallas. */
  links?: ResourceLinkConfig<Row>[];
  /** Operaciones del detalle, cada una con su permiso y su formulario. */
  actions?: ResourceActionConfig<Row>[];
  /** Textos que la API arma del registro y el detalle deja ver. */
  documents?: ResourceDocumentConfig[];
  /**
   * El recurso vive en el dispositivo: se lee de la base local y sus cambios
   * se suben cuando hay conexión. Sin él, la pantalla habla directo con la API.
   */
  local?: LocalTable;
}

/** Declara una sección del detalle con el tipo de sus renglones. */
export function defineSection<Row, Item>(
  section: DetailSectionConfig<Row, Item>,
): DetailSectionConfig<Row> {
  return section as DetailSectionConfig<Row>;
}

/** Declara una lista relacionada con el tipo de sus renglones. */
export function defineRelated<Row, Item>(
  related: RelatedListConfig<Row, Item>,
): RelatedListConfig<Row> {
  return related as RelatedListConfig<Row>;
}

/** Declara un resumen del detalle con el tipo de lo que devuelve la API. */
export function defineSummary<Row, Summary>(
  summary: DetailSummaryConfig<Row, Summary>,
): DetailSummaryConfig<Row> {
  return summary as DetailSummaryConfig<Row>;
}

/** Un módulo de la app: un grupo de recursos en el menú. */
export interface ModuleConfig {
  /** Segmento de la ruta en la app: `catalog`. */
  key: string;
  label: string;
  // Cada recurso trae su propio tipo de fila; el registro los guarda sin distinguirlos.
  resources: ResourceConfig<any>[];
  /**
   * Tablas del dispositivo que el módulo solo lee y que no son un recurso:
   * bajan por sincronización y entran al esquema local, sin ruta en la API.
   */
  localTables?: readonly LocalTable[];
}

/** Lo que un módulo escribe para declarar un recurso, con su tipo de fila. */
export function defineResource<Row extends ResourceRow>(
  config: ResourceConfig<Row>,
): ResourceConfig<Row> {
  return config;
}
