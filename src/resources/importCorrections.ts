import type { ImportField } from '@/core/api';

import type { FormValues } from './formModel';
import { toRequestBody } from './formModel';
import type { FieldConfig, FieldOption } from './types';

/** Lo que se corrigió de una fila, por campo. Una cadena vacía quita el dato. */
export type RowOverrides = Record<string, string>;

/** Las correcciones de una importación, por número de fila del archivo. */
export type ImportOverrides = Record<string, RowOverrides>;

/** Los importes se corrigen con centavos, igual que los guarda la API. */
const AMOUNT_DECIMALS = 2;

function choiceOptions(field: ImportField, current: string | undefined): FieldOption[] {
  const options: FieldOption[] = field.choices.map((choice) => ({
    value: choice.value,
    label: choice.name,
  }));
  // El archivo puede traer una opción que aún no existe, como una categoría nueva: se conserva.
  if (current && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: current });
  }
  return options;
}

function correctionField(field: ImportField, current: string | undefined): FieldConfig {
  const base = { name: field.key, label: field.title, required: field.is_required };
  switch (field.input) {
    case 'decimal':
      return { ...base, type: 'decimal', decimals: AMOUNT_DECIMALS, min: 0 };
    case 'choice':
      return {
        ...base,
        type: 'select',
        options: { kind: 'static', options: choiceOptions(field, current) },
      };
    default:
      return { ...base, type: 'text' };
  }
}

/** Los campos que se pueden corregir en una fila, con las opciones que da la API. */
export function correctionFields(
  fields: readonly ImportField[],
  values: Readonly<RowOverrides>,
): FieldConfig[] {
  return fields
    .filter((field) => field.editable)
    .map((field) => correctionField(field, values[field.key]));
}

/** Lo que el formulario trae como texto, igual que viajan los datos de la fila. */
function asText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function isSameValue(field: FieldConfig, before: string, after: string): boolean {
  if (before === after) {
    return true;
  }
  // «34» y «34.00» son el mismo precio: solo cambia la forma de escribirlo.
  return (
    field.type === 'decimal' && before !== '' && after !== '' && Number(before) === Number(after)
  );
}

/** Solo lo que cambió respecto a la fila; lo demás sigue saliendo del archivo. */
export function changedValues(
  fields: readonly FieldConfig[],
  values: Readonly<RowOverrides>,
  form: FormValues,
): RowOverrides {
  const body = toRequestBody(fields, form);
  const changes: RowOverrides = {};
  for (const field of fields) {
    const before = values[field.name] ?? '';
    const after = asText(body[field.name]);
    if (!isSameValue(field, before, after)) {
      changes[field.name] = after;
    }
  }
  return changes;
}
