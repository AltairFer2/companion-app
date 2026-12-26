import { createContext, useContext } from 'react';
import type { Control, FieldErrors } from 'react-hook-form';
import { Controller, useFieldArray, useFormContext, useWatch } from 'react-hook-form';

import { t } from '@/core/i18n';
import { ImageUploadField } from '@/core/media';
import {
  Button,
  Card,
  Checkbox,
  ChipGroup,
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

import { useFieldOptions, useFormSuggestions } from './data';
import type { FormValues } from './formModel';
import { emptyValues, isVisible } from './formModel';
import { QuickCreate } from './QuickCreate';
import type {
  FieldConfig,
  FormSuggestConfig,
  ImageFieldConfig,
  NumberFieldConfig,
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
/** Largo de «31/12/2026». */
const DATE_LENGTH = 10;

/** Lo que la API sugiere para cada campo, por su nombre: `category` o `variants.name`. */
const SuggestionsContext = createContext<Readonly<Record<string, unknown>>>({});

/** `variants.0.name` se sugiere como `variants.name`: igual para todos los renglones. */
function suggestionKey(path: string): string {
  return path.replace(/\.\d+(?=\.)/g, '');
}

function useSuggestion(path: string): unknown {
  return useContext(SuggestionsContext)[suggestionKey(path)];
}

/** Pone o quita una palabra del texto, respetando las demás. */
function toggleWord(text: string, word: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const present = words.some((item) => item.toLowerCase() === word.toLowerCase());
  return present
    ? words.filter((item) => item.toLowerCase() !== word.toLowerCase()).join(' ')
    : [...words, word].join(' ');
}

function hasWord(text: string, word: string): boolean {
  return text.split(/\s+/).some((item) => item.toLowerCase() === word.toLowerCase());
}

/**
 * Al cambiar un número, recalcula los campos que dependen de él en su grupo:
 * el renglón si está dentro de una lista, o el formulario.
 */
function useRecalculate(field: NumberFieldConfig, path: string) {
  const form = useFormContext<FormValues>();
  if (!field.recalculate) {
    return () => undefined;
  }
  const recalculate = field.recalculate;
  const prefix = path.includes('.') ? path.slice(0, path.lastIndexOf('.') + 1) : '';
  return (value: number | null) => {
    const group = prefix ? (form.getValues(prefix.slice(0, -1)) as FormValues) : form.getValues();
    const changes = recalculate({ ...group, [field.name]: value });
    for (const [name, changed] of Object.entries(changes)) {
      form.setValue(`${prefix}${name}`, changed, { shouldDirty: true, shouldValidate: true });
    }
  };
}

function SelectInput({ field, path, control, disabled }: FieldProps<SelectFieldConfig>) {
  const { options, needsConnection } = useFieldOptions(field.options);
  const suggested = useSuggestion(path);
  const suggestedOption = options.find((option) => option.value === suggested);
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
          {needsConnection ? <Text tone="muted">{t('select.needsConnection')}</Text> : null}
          {suggestedOption && (input.value === null || input.value === undefined) ? (
            <Row>
              <Button
                disabled={disabled}
                icon="lightbulb-on-outline"
                label={t('form.useSuggestion', { label: suggestedOption.label })}
                onPress={() => input.onChange(suggestedOption.value)}
                size="sm"
                variant="secondary"
              />
            </Row>
          ) : null}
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

function NumberInput({ field, path, control, disabled }: FieldProps<NumberFieldConfig>) {
  const recalculate = useRecalculate(field, path);
  return (
    <Controller
      control={control}
      name={path}
      render={({ field: input, fieldState }) => (
        <NumberField
          decimals={field.type === 'integer' ? 0 : (field.decimals ?? 2)}
          disabled={disabled}
          error={fieldState.error?.message}
          helpText={field.helpText}
          label={field.label}
          max={field.max}
          min={field.min}
          onBlur={input.onBlur}
          onChangeValue={(value) => {
            input.onChange(value);
            recalculate(value);
          }}
          prefix={field.prefix}
          required={field.required}
          suffix={field.suffix}
          value={typeof input.value === 'number' ? input.value : null}
        />
      )}
    />
  );
}

/** Palabras sugeridas bajo un texto: cada ficha pone o quita su palabra. */
function WordSuggestions({
  label,
  words,
  text,
  disabled,
  onChange,
}: {
  label: string;
  words: readonly string[];
  text: string;
  disabled: boolean;
  onChange: (text: string) => void;
}) {
  return (
    <ChipGroup
      disabled={disabled}
      label={t('form.suggestedWords', { label })}
      onToggle={(word) => onChange(toggleWord(text, word))}
      options={words.map((word) => ({ value: word, label: word }))}
      selected={words.filter((word) => hasWord(text, word))}
    />
  );
}

function SimpleInput({ field, path, control, disabled }: FieldProps<SimpleFieldConfig>) {
  const suggested = useSuggestion(path);
  const words = Array.isArray(suggested)
    ? suggested.filter((item): item is string => typeof item === 'string')
    : [];
  switch (field.type) {
    case 'select':
      return <SelectInput control={control} disabled={disabled} field={field} path={path} />;
    case 'integer':
    case 'decimal':
      return <NumberInput control={control} disabled={disabled} field={field} path={path} />;
    default:
      return (
        <PlainInput control={control} disabled={disabled} field={field} path={path} words={words} />
      );
  }
}

type PlainFieldConfig = Exclude<SimpleFieldConfig, SelectFieldConfig | NumberFieldConfig>;

function PlainInput({
  field,
  path,
  control,
  disabled,
  words,
}: FieldProps<PlainFieldConfig> & { words: readonly string[] }) {
  const suggested = useSuggestion(path);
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
              <Stack gap="xs">
                <Switch {...common} onValueChange={input.onChange} value={input.value === true} />
                {/* Solo se ofrece encenderlo: apagar lo que alguien marcó no se sugiere. */}
                {suggested === true && input.value !== true ? (
                  <Row>
                    <Button
                      disabled={disabled}
                      icon="lightbulb-on-outline"
                      label={t('form.suggestSwitch', { label: field.label })}
                      onPress={() => input.onChange(true)}
                      size="sm"
                      variant="secondary"
                    />
                  </Row>
                ) : null}
              </Stack>
            );
          case 'date':
            return (
              <TextField
                {...common}
                error={fieldState.error?.message}
                maxLength={DATE_LENGTH}
                onBlur={input.onBlur}
                onChangeText={input.onChange}
                placeholder={t('form.datePlaceholder')}
                required={field.required}
                value={typeof input.value === 'string' ? input.value : ''}
              />
            );
          default: {
            const text = typeof input.value === 'string' ? input.value : '';
            return (
              <Stack gap="xs">
                <TextField
                  {...common}
                  error={fieldState.error?.message}
                  maxLength={field.maxLength}
                  multiline={field.type === 'multiline'}
                  onBlur={input.onBlur}
                  onChangeText={input.onChange}
                  required={field.required}
                  tall={field.tall}
                  type={TEXT_TYPE[field.type]}
                  value={text}
                />
                {words.length > 0 ? (
                  <WordSuggestions
                    disabled={disabled}
                    label={field.label}
                    onChange={input.onChange}
                    text={text}
                    words={words}
                  />
                ) : null}
              </Stack>
            );
          }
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
  /** Sugerencias que la API calcula con lo capturado. */
  suggest?: FormSuggestConfig;
}

/**
 * Dibuja los campos de un formulario a partir de su configuración. Debe ir
 * dentro de un `FormProvider`: un campo puede recalcular a otros.
 */
export function ResourceFields({
  fields,
  control,
  errors,
  disabled = false,
  suggest,
}: ResourceFieldsProps) {
  // Se vigila todo el formulario solo si algún campo depende de otro o hay sugerencias.
  const conditional = fields.some((field) => field.visibleWhen !== undefined);
  const values = useWatch({ control, disabled: !conditional && !suggest }) as FormValues;
  const suggestions = useFormSuggestions(suggest, values);
  const visible = conditional ? fields.filter((field) => isVisible(field, values)) : fields;
  return (
    <SuggestionsContext.Provider value={suggestions}>
      <Stack gap="md">
        {visible.map((field) => {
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
    </SuggestionsContext.Provider>
  );
}
