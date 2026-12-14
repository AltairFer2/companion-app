import { z } from 'zod';

import { t } from '@/core/i18n';

import type { FieldConfig, NumberFieldConfig, RowsFieldConfig } from './types';

/** Valores del formulario, por nombre de campo. */
export type FormValues = Record<string, unknown>;

const DEFAULT_DECIMALS = 2;

function decimalsOf(field: NumberFieldConfig): number {
  return field.type === 'integer' ? 0 : (field.decimals ?? DEFAULT_DECIMALS);
}

function emptyValue(field: FieldConfig): unknown {
  switch (field.type) {
    case 'switch':
      return false;
    case 'multiselect':
      return [];
    case 'rows':
      return Array.from({ length: field.minRows ?? 0 }, () => emptyValues(field.fields));
    case 'integer':
    case 'decimal':
    case 'select':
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
    return emptyValue(field);
  }
  switch (field.type) {
    case 'integer':
    case 'decimal': {
      // La API entrega el dinero como texto («116.00»); el campo trabaja con número.
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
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

/** Convierte un registro de la API en los valores que edita el formulario. */
export function toFormValues(
  fields: readonly FieldConfig[],
  row: Record<string, unknown>,
): FormValues {
  return Object.fromEntries(
    fields.map((field) => [field.name, toFormValue(field, row[field.name])]),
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
      const value = z.union([z.string(), z.number()], { error: t('form.required') });
      return field.required ? value : value.nullable();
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
  return Object.fromEntries(fields.map((field) => [field.name, fieldSchema(field)]));
}

/** Validación del formulario, armada a partir de la configuración de campos. */
export function buildSchema(fields: readonly FieldConfig[]): z.ZodType<FormValues, FormValues> {
  return z.object(schemaShape(fields)) as unknown as z.ZodType<FormValues, FormValues>;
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
