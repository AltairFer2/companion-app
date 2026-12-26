import type { LocalColumnType, LocalFields, LocalWriteOnly } from './types';

/** Valores de `id_estatus_fk`, del catálogo `cat_estatus`. */
export const STATUS_ACTIVE = 1;
export const STATUS_INACTIVE = 2;
export const STATUS_COLUMN = 'id_estatus_fk';
export const VERSION_COLUMN = 'version';

/** Columnas que tiene toda tabla que baja y que la API entrega en todo registro. */
const COMMON_FIELDS: LocalFields = {
  version: { column: VERSION_COLUMN, type: 'integer' },
  created_at: { column: 'creado_en', type: 'text' },
  updated_at: { column: 'actualizado_en', type: 'text' },
};

export type LocalRow = Readonly<Record<string, unknown>>;

function toApiValue(value: unknown, type: LocalColumnType): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (type === 'boolean') {
    return value === 1 || value === true;
  }
  return type === 'integer' ? Number(value) : String(value);
}

function toLocalValue(value: unknown, type: LocalColumnType): unknown {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (type === 'boolean') {
    return value ? 1 : 0;
  }
  return type === 'integer' ? Number(value) : String(value);
}

/**
 * Una fila local con la forma en que la API entrega el registro: lo que se
 * captura (`fields`) y lo que solo se lee (`readOnly`).
 */
export function fromLocalRow(
  fields: LocalFields,
  row: LocalRow,
  readOnly: LocalFields = {},
): Record<string, unknown> {
  const result: Record<string, unknown> = {
    id: row.id,
    is_active: row[STATUS_COLUMN] === STATUS_ACTIVE,
  };
  for (const [field, local] of Object.entries({ ...COMMON_FIELDS, ...readOnly, ...fields })) {
    result[field] = toApiValue(row[local.column], local.type);
  }
  return result;
}

/** Las columnas locales de los campos capturados. Lo que no se capturó no se toca. */
export function toLocalColumns(
  fields: LocalFields,
  body: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const columns: Record<string, unknown> = {};
  for (const [field, local] of Object.entries(fields)) {
    if (field in body) {
      columns[local.column] = toLocalValue(body[field], local.type);
    }
  }
  return columns;
}

/**
 * Los campos de la API de un cambio guardado en la cola. Las columnas que la
 * API maneja por su cuenta (estado, versión, fechas) no viajan.
 */
export function toApiPayload(
  fields: LocalFields,
  columns: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [field, local] of Object.entries(fields)) {
    if (!(local.column in columns)) {
      continue;
    }
    const value = toApiValue(columns[local.column], local.type);
    if (value !== null || !local.omitWhenNull) {
      payload[field] = value;
    }
  }
  return payload;
}

type WriteOnly = Readonly<Record<string, LocalWriteOnly>>;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/**
 * Las columnas locales de los objetos de solo escritura capturados
 * (`LocalTable.writeOnly`). Lo que no llegó como objeto no se toca.
 */
export function toWriteOnlyColumns(
  objects: WriteOnly = {},
  body: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const columns: Record<string, unknown> = {};
  for (const [field, object] of Object.entries(objects)) {
    const captured = body[field];
    if (isRecord(captured)) {
      Object.assign(columns, toLocalColumns(object.fields, captured));
    }
  }
  return columns;
}

/**
 * Los objetos de solo escritura de un cambio guardado en la cola, anidados como
 * los recibe la API. Un objeto sin ningún dato no viaja: nadie lo capturó.
 */
export function toWriteOnlyPayload(
  objects: WriteOnly = {},
  columns: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [field, object] of Object.entries(objects)) {
    const nested = toApiPayload(object.fields, columns);
    if (Object.values(nested).some((value) => value !== null)) {
      payload[field] = nested;
    }
  }
  return payload;
}
