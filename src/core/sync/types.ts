/**
 * Cómo vive un recurso en la base local del dispositivo.
 *
 * PowerSync baja las tablas del servidor con sus nombres en español. Un recurso
 * declara qué columna local guarda cada campo de la API, y con eso la app lee
 * de SQLite, escribe a la cola y la sube a `/sync/upload/` sin piezas propias.
 */

/**
 * Cómo se guarda una columna en SQLite. `boolean` va como 1 o 0. El dinero y las
 * tasas van como texto con sus decimales, igual que en la API.
 */
export type LocalColumnType = 'text' | 'integer' | 'boolean';

export interface LocalColumn {
  /** Nombre en la base, en español: `nombre`. */
  column: string;
  type: LocalColumnType;
  /**
   * La API no acepta `null` en este campo: sin valor local no se sube y la API
   * aplica su valor por omisión, igual que cuando el formulario no lo envía.
   */
  omitWhenNull?: boolean;
}

/** Campo de la API → su columna local. */
export type LocalFields = Readonly<Record<string, LocalColumn>>;

/**
 * Filas de otra tabla que la API entrega dentro del registro: las
 * presentaciones de un producto (`rows`) o los ids de sus impuestos (`ids`).
 */
export type LocalChild =
  | {
      kind: 'rows';
      table: string;
      /** Columna que apunta al registro padre: `id_producto_fk`. */
      parentColumn: string;
      fields: LocalFields;
    }
  | {
      kind: 'ids';
      table: string;
      parentColumn: string;
      /** Columna con el id que forma la lista: `id_impuesto_fk`. */
      valueColumn: string;
    };

/** Un dato de otra tabla que la API entrega con el registro: el nombre de su marca. */
export interface LocalLookup {
  table: string;
  /** Columna del registro con el id de la otra tabla: `id_marca_fk`. */
  key: string;
  /** Columna de la otra tabla que se entrega: `nombre`. */
  column: string;
}

export interface LocalTable {
  /** Nombre de la tabla, el mismo del servidor: `ope_marca`. */
  table: string;
  fields: LocalFields;
  /**
   * Campos de la API que el buscador compara. El de una hija se escribe con su
   * lista: `variants.sku` encuentra el producto por el SKU de una presentación.
   */
  search?: readonly string[];
  children?: Readonly<Record<string, LocalChild>>;
  lookups?: Readonly<Record<string, LocalLookup>>;
  /**
   * Campos que la API calcula de otros, como `is_service` del tipo de producto.
   * Se calculan al leer; al guardar se convierten con `prepare`.
   */
  derived?: Readonly<Record<string, (row: Readonly<Record<string, unknown>>) => unknown>>;
  /**
   * Ajusta lo capturado antes de guardarlo en el dispositivo, cuando un campo de
   * la API no tiene columna propia.
   */
  prepare?: (
    body: Readonly<Record<string, unknown>>,
    current: Readonly<Record<string, unknown>> | undefined,
  ) => Record<string, unknown>;
  /**
   * El dispositivo guarda solo parte del registro: lo demás nunca baja, como el
   * teléfono de un cliente. Con conexión el recurso se pide y se guarda completo
   * en la API; sin ella, solo se ven y se cambian los campos de `fields`.
   */
  partial?: boolean;
  /**
   * La API da de alta los registros iniciales del negocio la primera vez que se
   * le pide la lista, como las formas de pago. Con conexión la lista se le pide
   * una vez para que existan; llegan al dispositivo por sincronización.
   */
  seededOnList?: boolean;
}

/** Un cambio que el servidor no aceptó, para avisarle a la persona. */
export interface RejectedChange {
  table: string;
  id: string;
  code: string;
  message: string;
}
