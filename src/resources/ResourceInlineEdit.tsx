import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

import { ApiError, errorMessage } from '@/core/api';
import { useApi } from '@/core/auth';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import { Banner, Button, ErrorState, LoadingState, Row, Stack } from '@/ui';

import { resourceKeys } from './data';
import type { FormValues } from './formModel';
import { buildSchema, flattenFieldErrors, toFormValues, toRequestBody } from './formModel';
import { ResourceFields } from './ResourceFields';
import type { FieldConfig, ResourceConfig, ResourceRow } from './types';

/**
 * Va fuera de las llaves del recurso: lo que se edita aquí se pide una vez al
 * abrir, no cada vez que cambia la base del dispositivo.
 */
const INLINE_EDIT_KEY = 'inline-edit';

export interface ResourceInlineEditProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  id: string;
  /**
   * Los campos del recurso que se editan aquí, por nombre. Si uno depende de otro
   * (`visibleWhen`), los dos van en la lista.
   */
  fields: readonly string[];
  onSaved: (saved: Row) => void;
  onCancel: () => void;
}

interface FormProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  row: Row;
  fields: readonly FieldConfig[];
  onSaved: (saved: Row) => void;
  onCancel: () => void;
}

function Form<Row extends ResourceRow>({ config, row, fields, onSaved, onCancel }: FormProps<Row>) {
  const api = useApi();
  const queryClient = useQueryClient();
  const schema = useMemo(() => buildSchema(fields), [fields]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(fields, row as Record<string, unknown>),
  });
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<Row>(`${config.path}${row.id}/`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resourceKeys.all(config.path) }),
  });

  const submit = form.handleSubmit((values) => {
    const body = toRequestBody(fields, values);
    if (row.version !== undefined) {
      // La versión viaja de vuelta: si alguien más cambió el registro, la API lo avisa.
      body.version = row.version;
    }
    save.mutate(body, {
      onSuccess: onSaved,
      onError: (error) => {
        if (!(error instanceof ApiError)) {
          return;
        }
        for (const [path, message] of Object.entries(flattenFieldErrors(error.fields))) {
          form.setError(path, { message });
        }
      },
    });
  });

  return (
    <Stack gap="md">
      {save.isError ? <Banner message={errorMessage(save.error)} tone="danger" /> : null}
      <FormProvider {...form}>
        <ResourceFields
          control={form.control}
          disabled={save.isPending}
          errors={form.formState.errors}
          fields={fields}
        />
      </FormProvider>
      <Row gap="sm" justify="end">
        <Button
          disabled={save.isPending}
          label={t('common.cancel')}
          onPress={onCancel}
          variant="secondary"
        />
        <Button label={t('resource.save')} loading={save.isPending} onPress={() => void submit()} />
      </Row>
    </Stack>
  );
}

/**
 * Edita unos cuantos campos de un registro sin salir de donde se está: dentro de
 * una ventana o de una pantalla que no puede perder lo que lleva capturado. Usa
 * la configuración del recurso: los mismos campos, con sus reglas y el permiso
 * de cada uno. Lee el registro de la API y guarda solo esos campos, así que
 * necesita conexión.
 */
export function ResourceInlineEdit<Row extends ResourceRow>({
  config,
  id,
  fields: names,
  onSaved,
  onCancel,
}: ResourceInlineEditProps<Row>) {
  const api = useApi();
  const can = usePermissions();
  const canUpdate = config.permissions.update !== undefined && can(config.permissions.update);
  // Un campo sin permiso no se ve ni se envía, igual que en el formulario del recurso.
  const fields = useMemo(
    () =>
      canUpdate
        ? config.fields.filter(
            (field) =>
              names.includes(field.name) &&
              (field.permission === undefined || can(field.permission)),
          )
        : [],
    [canUpdate, config.fields, names, can],
  );
  const row = useQuery({
    queryKey: [INLINE_EDIT_KEY, config.path, id],
    queryFn: () => api.get<Row>(`${config.path}${id}/`),
    enabled: fields.length > 0,
    // Trae el registro completo de la API: al cerrar no se queda en el caché.
    gcTime: 0,
    staleTime: 0,
  });

  if (fields.length === 0) {
    return (
      <Stack gap="md">
        <Banner message={t('resource.inlineEditNoPermission')} tone="warning" />
        <Row justify="end">
          <Button label={t('common.close')} onPress={onCancel} variant="secondary" />
        </Row>
      </Stack>
    );
  }
  if (row.isPending) {
    return <LoadingState />;
  }
  if (row.isError) {
    return (
      <Stack gap="md">
        <ErrorState message={errorMessage(row.error)} onRetry={() => void row.refetch()} />
        <Row justify="end">
          <Button label={t('common.cancel')} onPress={onCancel} variant="secondary" />
        </Row>
      </Stack>
    );
  }
  return (
    <Form config={config} fields={fields} onCancel={onCancel} onSaved={onSaved} row={row.data} />
  );
}
