import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

import { ApiError, errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import { Banner, Button, Card, ErrorState, LoadingState, Row, Screen, useToast } from '@/ui';

import { useResourceRow, useSaveResource } from './data';
import type { FormValues } from './formModel';
import {
  buildSchema,
  emptyValues,
  flattenFieldErrors,
  toFormValues,
  toRequestBody,
} from './formModel';
import { ResourceFields } from './ResourceFields';
import type { FieldConfig, ResourceConfig, ResourceRow } from './types';

interface FormProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  basePath: string;
  /** Registro que se edita. Sin él, el formulario crea uno nuevo. */
  row?: Row;
  /** Valores ya puestos en un registro nuevo, como el cliente al dar un crédito desde él. */
  initialValues?: Readonly<Record<string, string>>;
  onSaved?: (saved: Row) => void;
}

/** Un registro nuevo con los valores que llegaron en la dirección, si el campo existe. */
function newRecordValues(
  fields: readonly FieldConfig[],
  initialValues: Readonly<Record<string, string>> = {},
): FormValues {
  const values = emptyValues(fields);
  for (const field of fields) {
    const given = initialValues[field.name];
    if (given !== undefined && (field.type === 'select' || field.type === 'text')) {
      values[field.name] = given;
    }
  }
  return values;
}

function Form<Row extends ResourceRow>({
  config,
  basePath,
  row,
  initialValues,
  onSaved,
}: FormProps<Row>) {
  const router = useRouter();
  const { showToast } = useToast();
  const save = useSaveResource(config);
  const can = usePermissions();
  const fields = useMemo(
    () => config.fields.filter((field) => field.permission === undefined || can(field.permission)),
    [config.fields, can],
  );
  const schema = useMemo(() => buildSchema(fields), [fields]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: row
      ? toFormValues(fields, row as Record<string, unknown>)
      : newRecordValues(fields, initialValues),
  });

  const leave = () => (router.canGoBack() ? router.back() : router.replace(basePath));

  const submit = form.handleSubmit((values) => {
    const body = toRequestBody(fields, values);
    if (row?.version !== undefined) {
      // La versión viaja de vuelta: si alguien más cambió el registro, la API lo avisa.
      body.version = row.version;
    }
    save.mutate(
      { id: row?.id, body },
      {
        onSuccess: (saved) => {
          showToast({
            message: t('resource.saved', { name: config.describe(saved) }),
            tone: 'success',
          });
          if (onSaved) {
            onSaved(saved);
          } else {
            leave();
          }
        },
        onError: (error) => {
          if (!(error instanceof ApiError)) {
            return;
          }
          for (const [path, message] of Object.entries(flattenFieldErrors(error.fields))) {
            form.setError(path, { message });
          }
        },
      },
    );
  });

  return (
    <Card gap="lg" padding="lg">
      {save.isError ? <Banner message={errorMessage(save.error)} tone="danger" /> : null}
      <FormProvider {...form}>
        <ResourceFields
          control={form.control}
          disabled={save.isPending}
          errors={form.formState.errors}
          fields={fields}
          suggest={config.suggest}
        />
      </FormProvider>
      <Row gap="sm" justify="end">
        <Button
          disabled={save.isPending}
          label={t('common.cancel')}
          onPress={leave}
          variant="secondary"
        />
        <Button label={t('resource.save')} loading={save.isPending} onPress={() => void submit()} />
      </Row>
    </Card>
  );
}

export interface ResourceFormScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** Ruta de la lista en la app: `/catalog/products`. */
  basePath: string;
  /** Id del registro a editar. Sin él, la pantalla crea uno nuevo. */
  id?: string;
  /**
   * Qué hacer al guardar. Sin él, la pantalla regresa a la lista; con él, se
   * queda en el formulario: es el caso de un registro único, como el negocio.
   */
  onSaved?: (saved: Row) => void;
  /** Valores ya puestos en un registro nuevo. */
  initialValues?: Readonly<Record<string, string>>;
}

/** Formulario de cualquier recurso, armado con su configuración de campos. */
export function ResourceFormScreen<Row extends ResourceRow>({
  config,
  basePath,
  id,
  onSaved,
  initialValues,
}: ResourceFormScreenProps<Row>) {
  const row = useResourceRow(config, id);
  const title =
    id === undefined
      ? t('resource.new', { singular: config.singular })
      : t('resource.edit', { singular: config.singular });

  if (id !== undefined && row.isPending) {
    return (
      <Screen title={title}>
        <LoadingState />
      </Screen>
    );
  }
  if (id !== undefined && row.isError) {
    return (
      <Screen title={title}>
        <ErrorState message={errorMessage(row.error)} onRetry={() => void row.refetch()} />
      </Screen>
    );
  }

  return (
    <Screen title={title}>
      {/* La llave reinicia el formulario cuando llega una versión nueva del registro. */}
      <Form
        basePath={basePath}
        config={config}
        initialValues={initialValues}
        key={row.data?.version ?? 'new'}
        onSaved={onSaved}
        row={row.data}
      />
    </Screen>
  );
}
