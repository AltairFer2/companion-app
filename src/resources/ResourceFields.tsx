import type { Control, FieldErrors } from 'react-hook-form';
import { Controller, useFieldArray } from 'react-hook-form';

import { t } from '@/core/i18n';
import { ImageUploadField } from '@/core/media';
import {
  Button,
  Card,
  Checkbox,
  Columns,
  FormField,
  IconButton,
  NumberField,
  Row,
  Select,
  Stack,
  Switch,
  Text,
  TextField,
} from '@/ui';

import { useFieldOptions } from './data';
import type { FormValues } from './formModel';
import { emptyValues } from './formModel';
import { QuickCreate } from './QuickCreate';
import type {
  FieldConfig,
  ImageFieldConfig,
  MultiSelectFieldConfig,
  OptionValue,
  RowsFieldConfig,
  SelectFieldConfig,
  SimpleFieldConfig,
} from './types';

interface FieldProps<Config extends FieldConfig = FieldConfig> {
  field: Config;
  /** Ruta del campo en el formulario: `name` o `variants.0.sku`. */
  path: string;
  control: Control<FormValues>;
  disabled: boolean;
}

const TEXT_TYPE = { text: 'text', multiline: 'text', email: 'email', phone: 'phone' } as const;
/** A partir de cuántas opciones conviene buscar en vez de recorrer la lista. */
const SEARCHABLE_FROM = 8;

function SelectInput({ field, path, control, disabled }: FieldProps<SelectFieldConfig>) {
  const { options } = useFieldOptions(field.options);
  return (
    <Controller
      control={control}
      name={path}
      render={({ field: input, fieldState }) => (
        <Stack gap="xs">
          <Select<OptionValue>
            clearable={!field.required}
            disabled={disabled}
            error={fieldState.error?.message}
            helpText={field.helpText}
            label={field.label}
            onChange={input.onChange}
            options={options}
            required={field.required}
            searchable={options.length > SEARCHABLE_FROM}
            value={(input.value as OptionValue | null) ?? null}
          />
          {field.quickCreate && field.options.kind === 'resource' ? (
            <QuickCreate
              config={field.quickCreate}
              disabled={disabled}
              onCreated={input.onChange}
              path={field.options.path}
            />
          ) : null}
        </Stack>
      )}
    />
  );
}

function ImageInput({ field, path, control, disabled }: FieldProps<ImageFieldConfig>) {
  return (
    <Controller
      control={control}
      name={path}
      render={({ field: input, fieldState }) => (
        <ImageUploadField
          disabled={disabled}
          error={fieldState.error?.message}
          helpText={field.helpText}
          label={field.label}
          onChange={input.onChange}
          required={field.required}
          shape={field.shape}
          value={typeof input.value === 'string' ? input.value : null}
        />
      )}
    />
  );
}

function MultiSelectInput({ field, path, control, disabled }: FieldProps<MultiSelectFieldConfig>) {
  const { options, loading } = useFieldOptions(field.options);
  return (
    <Controller
      control={control}
      name={path}
      render={({ field: input, fieldState }) => {
        const selected = Array.isArray(input.value) ? (input.value as OptionValue[]) : [];
        const toggle = (value: OptionValue, checked: boolean) =>
          input.onChange(
            checked ? [...selected, value] : selected.filter((item) => item !== value),
          );
        return (
          <FormField
            error={fieldState.error?.message}
            helpText={field.helpText}
            label={field.label}
            required={field.required}
          >
            {!loading && options.length === 0 ? (
              <Text size="sm" tone="muted">
                {t('select.noOptions')}
              </Text>
            ) : null}
            <Row gap="md" wrap>
              {options.map((option) => (
                <Checkbox
                  checked={selected.includes(option.value)}
                  disabled={disabled}
                  key={option.value}
                  label={option.label}
                  onChange={(checked) => toggle(option.value, checked)}
                />
              ))}
            </Row>
          </FormField>
        );
      }}
    />
  );
}

function SimpleInput({ field, path, control, disabled }: FieldProps<SimpleFieldConfig>) {
  if (field.type === 'select') {
    return <SelectInput control={control} disabled={disabled} field={field} path={path} />;
  }
  return (
    <Controller
      control={control}
      name={path}
      render={({ field: input, fieldState }) => {
        const common = {
          disabled,
          helpText: field.helpText,
          label: field.label,
        };
        switch (field.type) {
          case 'switch':
            return (
              <Switch {...common} onValueChange={input.onChange} value={input.value === true} />
            );
          case 'integer':
          case 'decimal':
            return (
              <NumberField
                {...common}
                decimals={field.type === 'integer' ? 0 : (field.decimals ?? 2)}
                error={fieldState.error?.message}
                max={field.max}
                min={field.min}
                onBlur={input.onBlur}
                onChangeValue={input.onChange}
                prefix={field.prefix}
                required={field.required}
                suffix={field.suffix}
                value={typeof input.value === 'number' ? input.value : null}
              />
            );
          default:
            return (
              <TextField
                {...common}
                error={fieldState.error?.message}
                maxLength={field.maxLength}
                multiline={field.type === 'multiline'}
                onBlur={input.onBlur}
                onChangeText={input.onChange}
                required={field.required}
                type={TEXT_TYPE[field.type]}
                value={typeof input.value === 'string' ? input.value : ''}
              />
            );
        }
      }}
    />
  );
}

function rootMessage(errors: FieldErrors<FormValues>, name: string): string | undefined {
  const error = errors[name] as { message?: string; root?: { message?: string } } | undefined;
  return error?.root?.message ?? error?.message;
}

interface RowsInputProps extends FieldProps<RowsFieldConfig> {
  errors: FieldErrors<FormValues>;
}

function RowsInput({ field, path, control, disabled, errors }: RowsInputProps) {
  // El renglón conserva su propio `id` (el de la API): la llave de React va en otro nombre.
  // Los valores son un diccionario abierto, así que el tipo no sabe que esta ruta es una lista.
  const {
    fields: rows,
    append,
    remove,
  } = useFieldArray({
    control,
    name: path as never,
    keyName: 'rowKey',
  });
  const minRows = field.minRows ?? 0;

  return (
    <FormField
      error={rootMessage(errors, field.name)}
      helpText={field.helpText}
      label={field.label}
      required={field.required}
    >
      <Stack gap="sm">
        {rows.map((row, index) => (
          <Card gap="sm" key={row.rowKey} padding="md">
            <Row align="center" justify="between">
              <Text tone="muted" weight="medium">
                {t('form.rowNumber', { label: field.rowLabel, number: index + 1 })}
              </Text>
              {rows.length > minRows ? (
                <IconButton
                  accessibilityLabel={t('form.removeRow', {
                    label: field.rowLabel,
                    number: index + 1,
                  })}
                  disabled={disabled}
                  icon="close"
                  onPress={() => remove(index)}
                />
              ) : null}
            </Row>
            <Columns gap="md">
              {field.fields.map((child) => (
                <SimpleInput
                  control={control}
                  disabled={disabled}
                  field={child}
                  key={child.name}
                  path={`${path}.${index}.${child.name}`}
                />
              ))}
            </Columns>
          </Card>
        ))}
        <Row>
          <Button
            disabled={disabled}
            icon="plus"
            label={field.addLabel}
            onPress={() => append(emptyValues(field.fields))}
            variant="secondary"
          />
        </Row>
      </Stack>
    </FormField>
  );
}

export interface ResourceFieldsProps {
  fields: readonly FieldConfig[];
  control: Control<FormValues>;
  errors: FieldErrors<FormValues>;
  disabled?: boolean;
}

/** Dibuja los campos de un formulario a partir de su configuración. */
export function ResourceFields({ fields, control, errors, disabled = false }: ResourceFieldsProps) {
  return (
    <Stack gap="md">
      {fields.map((field) => {
        if (field.type === 'rows') {
          return (
            <RowsInput
              control={control}
              disabled={disabled}
              errors={errors}
              field={field}
              key={field.name}
              path={field.name}
            />
          );
        }
        if (field.type === 'multiselect') {
          return (
            <MultiSelectInput
              control={control}
              disabled={disabled}
              field={field}
              key={field.name}
              path={field.name}
            />
          );
        }
        if (field.type === 'image') {
          return (
            <ImageInput
              control={control}
              disabled={disabled}
              field={field}
              key={field.name}
              path={field.name}
            />
          );
        }
        return (
          <SimpleInput
            control={control}
            disabled={disabled}
            field={field}
            key={field.name}
            path={field.name}
          />
        );
      })}
    </Stack>
  );
}
