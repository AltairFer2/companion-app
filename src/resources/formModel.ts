import { z } from 'zod';

import { t } from '@/core/i18n';

import type { FieldConfig, NumberFieldConfig, RowsFieldConfig } from './types';

/** Valores del formulario, por nombre de campo. */
export type FormValues = Record<string, unknown>;

const DEFAULT_DECIMALS = 2;
/** Una fecha como se escribe en México: 31/12/2026. */
const TYPED_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
/** Una fecha como la entrega y la recibe la API: 2026-12-31. */
const API_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function decimalsOf(field: NumberFieldConfig): number {
  return field.type === 'integer' ? 0 : (field.decimals ?? DEFAULT_DECIMALS);
}

/** «31/12/2026» como «2026-12-31», o `null` si no es una fecha que exista. */
export function typedDateToApi(text: string): string | null {
  const match = TYPED_DATE.exec(text.trim());
  if (!match) {
    return null;
  }
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const exists =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!exists) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** «2026-12-31» de la API como «31/12/2026». Lo que no sea una fecha queda igual. */
export function apiDateToTyped(value: string): string {
  const match = API_DATE.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

/** Si el campo se ve con los valores actuales del formulario. */
export function isVisible(field: FieldConfig, values: FormValues): boolean {
  return (
    field.visibleWhen === undefined || values[field.visibleWhen.field] === field.visibleWhen.equals
  );
}

function isBlank(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0)
  );
}

function emptyValue(field: FieldConfig): unknown {
  switch (field.type) {
    case 'switch':
      return false;
    case 'multiselect':
      return [];
    case 'rows':
      return Array.from({ length: field.minRows ?? 0 }, () => emptyValues(field.fields));
    case 'select':
      return field.defaultValue ?? null;
    case 'integer':
    case 'decimal':
    case 'image':
      return null;
    default:
      return '';
  }
}

/** Formulario en blanco para un registro nuevo. */
export function emptyValues(fields: readonly FieldConfig[]): FormValues {
  return Object.fromEntries(fields.map((field) => [field.name, emptyValue(field)]));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFormValue(field: FieldConfig, value: unknown): unknown {
  if (value === undefined || value === null) {
    // Un registro guardado sin opción sigue sin ella: la de omisión es solo para los nuevos.
    return field.type === 'select' ? null : emptyValue(field);
  }
  switch (field.type) {
    case 'integer':
    case 'decimal': {
      // La API entrega el dinero como texto («116.00»); el campo trabaja con número.
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    case 'date':
      return typeof value === 'string' ? apiDateToTyped(value) : '';
    case 'rows':
      return Array.isArray(value)
        ? value.map((row) => ({
            // El `id` del renglón no es un campo visible, pero identifica qué renglón se edita.
            ...(isRecord(row) && typeof row.id === 'string' ? { id: row.id } : {}),
            ...toFormValues(field.fields, isRecord(row) ? row : {}),
          }))
        : [];
    default:
      return value;
  }
}

/** Un campo de ayuda: se calcula y no viaja a la API. */
function isVirtual(field: FieldConfig): boolean {
  return (field.type === 'integer' || field.type === 'decimal') && field.virtual !== undefined;
}

/** Convierte un registro de la API en los valores que edita el formulario. */
export function toFormValues(
  fields: readonly FieldConfig[],
  row: Record<string, unknown>,
): FormValues {
  return Object.fromEntries(
    fields.map((field) => [
      field.name,
      (field.type === 'integer' || field.type === 'decimal') && field.virtual
        ? field.virtual.initial(row)
        : toFormValue(field, row[field.name]),
    ]),
  );
}

function toRequestValue(field: FieldConfig, value: unknown): unknown {
  switch (field.type) {
    case 'integer':
      return typeof value === 'number' ? value : null;
    case 'decimal':
      return typeof value === 'number' ? value.toFixed(decimalsOf(field)) : null;
    case 'text':
    case 'multiline':
    case 'email':
    case 'phone': {
      const text = typeof value === 'string' ? value.trim() : '';
      // Un texto opcional vacío viaja como `null`: la API no guarda cadenas vacías.
      return text === '' && !field.required ? null : text;
    }
    case 'image':
      // Sin imagen viaja `null`, que también es como se quita la que había.
      return typeof value === 'string' && value !== '' ? value : null;
    case 'date':
      return typeof value === 'string' ? typedDateToApi(value) : null;
    case 'rows':
      return Array.isArray(value)
        ? value.map((row: Record<string, unknown>) => ({
            ...(typeof row.id === 'string' ? { id: row.id } : {}),
            ...toRequestBody(field.fields, row),
          }))
        : [];
    default:
      return value;
  }
}

/** Convierte los valores del formulario en el cuerpo que espera la API. */
export function toRequestBody(
  fields: readonly FieldConfig[],
  values: FormValues,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const field of fields) {
    if (!isVisible(field, values) || isVirtual(field)) {
      continue;
    }
    const value = toRequestValue(field, values[field.name]);
    // Un número opcional sin capturar no se envía: la API aplica su valor por omisión.
    if (value === null && (field.type === 'integer' || field.type === 'decimal')) {
      continue;
    }
    body[field.name] = value;
  }
  return body;
}

function numberSchema(field: NumberFieldConfig): z.ZodType {
  let schema = z.number({ error: t('form.required') });
  if (field.min !== undefined) {
    schema = schema.min(field.min, t('form.min', { min: field.min }));
  }
  if (field.max !== undefined) {
    schema = schema.max(field.max, t('form.max', { max: field.max }));
  }
  return field.required ? schema : schema.nullable();
}

function rowsSchema(field: RowsFieldConfig): z.ZodType {
  const rows = z.array(z.looseObject(schemaShape(field.fields)));
  const minRows = field.minRows ?? 0;
  return minRows > 0 ? rows.min(minRows, t('form.minRows', { min: minRows })) : rows;
}

function fieldSchema(field: FieldConfig): z.ZodType {
  switch (field.type) {
    case 'switch':
      return z.boolean();
    case 'integer':
    case 'decimal':
      return numberSchema(field);
    case 'select': {
      const option = z.union([z.string(), z.number()]);
      // Con `z.union` sola, el mensaje de un valor vacío salía en inglés, del miembro que falló.
      return field.required
        ? z.unknown().refine((input) => option.safeParse(input).success, t('form.required'))
        : option.nullable();
    }
    case 'multiselect': {
      const values = z.array(z.union([z.string(), z.number()]));
      return field.required ? values.min(1, t('form.required')) : values;
    }
    case 'rows':
      return rowsSchema(field);
    case 'image': {
      const path = z.string({ error: t('form.required') });
      return field.required ? path.min(1, t('form.required')) : path.nullable();
    }
    case 'date': {
      const date = z
        .string()
        .trim()
        .refine((text) => typedDateToApi(text) !== null, t('form.invalidDate'));
      return field.required ? date : z.union([z.literal(''), date]);
    }
    default: {
      let text = z.string().trim();
      if (field.required) {
        text = text.min(1, t('form.required'));
      }
      if (field.maxLength !== undefined) {
        text = text.max(field.maxLength, t('form.maxLength', { max: field.maxLength }));
      }
      if (field.type === 'email') {
        const email = text.pipe(z.email(t('form.invalidEmail')));
        return field.required ? email : z.union([z.literal(''), email]);
      }
      return text;
    }
  }
}

function schemaShape(fields: readonly FieldConfig[]): Record<string, z.ZodType> {
  return Object.fromEntries(
    fields.map((field) => [
      field.name,
      // Un campo que puede ocultarse se valida suelto; si es obligatorio, se revisa en `buildSchema`.
      field.visibleWhen
        ? fieldSchema({ ...field, required: false }).optional()
        : fieldSchema(field),
    ]),
  );
}

/** Validación del formulario, armada a partir de la configuración de campos. */
export function buildSchema(fields: readonly FieldConfig[]): z.ZodType<FormValues, FormValues> {
  const conditional = fields.filter((field) => field.visibleWhen && field.required);
  return z.object(schemaShape(fields)).superRefine(
    (values, context) => {
      for (const field of conditional) {
        if (isVisible(field, values) && isBlank(values[field.name])) {
          context.addIssue({ code: 'custom', path: [field.name], message: t('form.required') });
        }
      }
    },
    // Se revisa aunque otros campos ya tengan errores: así se marcan todos de una vez.
    { when: () => true },
  ) as unknown as z.ZodType<FormValues, FormValues>;
}

/**
 * Aplana los errores por campo de la API a rutas del formulario:
 * `{variants: [{sku: ['Ya existe']}]}` se vuelve `{'variants.0.sku': 'Ya existe'}`.
 */
export function flattenFieldErrors(fields: unknown, prefix = ''): Record<string, string> {
  const flat: Record<string, string> = {};
  if (Array.isArray(fields)) {
    const firstText = fields.find((item) => typeof item === 'string');
    if (typeof firstText === 'string') {
      flat[prefix] = firstText;
      return flat;
    }
    fields.forEach((item, index) => {
      Object.assign(flat, flattenFieldErrors(item, prefix ? `${prefix}.${index}` : String(index)));
    });
    return flat;
  }
  if (isRecord(fields)) {
    for (const [name, detail] of Object.entries(fields)) {
      Object.assign(flat, flattenFieldErrors(detail, prefix ? `${prefix}.${name}` : name));
    }
    return flat;
  }
  if (typeof fields === 'string' && prefix) {
    flat[prefix] = fields;
  }
  return flat;
}
