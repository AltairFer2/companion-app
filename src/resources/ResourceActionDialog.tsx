import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

import { ApiError, errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { Banner, Button, Modal, Row, Text, useToast } from '@/ui';

import { useActionsOffline, useResourceAction } from './data';
import type { FormValues } from './formModel';
import { buildSchema, emptyValues, flattenFieldErrors, toRequestBody } from './formModel';
import { ResourceFields } from './ResourceFields';
import type { ResourceActionConfig, ResourceConfig, ResourceRow } from './types';

export interface ResourceActionDialogProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  action: ResourceActionConfig<Row>;
  id: string;
  onClose: () => void;
}

/**
 * Ventana con el formulario de una operación del detalle, como «Registrar
 * abono». Se monta al abrirla, así que cada vez empieza en blanco.
 */
export function ResourceActionDialog<Row extends ResourceRow>({
  config,
  action,
  id,
  onClose,
}: ResourceActionDialogProps<Row>) {
  const { showToast } = useToast();
  const run = useResourceAction(config, action);
  // La conexión puede irse con la ventana abierta: no se manda nada a ciegas.
  const offline = useActionsOffline(config);
  const schema = useMemo(() => buildSchema(action.fields), [action.fields]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: emptyValues(action.fields),
  });

  const submit = form.handleSubmit((values) => {
    run.mutate(
      { id, body: toRequestBody(action.fields, values) },
      {
        onSuccess: (reflected) => {
          showToast(
            reflected
              ? { message: action.doneMessage, tone: 'success' }
              : {
                  message: t('resource.actionSeenOnSync', { done: action.doneMessage }),
                  tone: 'info',
                },
          );
          onClose();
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
    <Modal
      footer={
        <Row gap="sm" justify="end">
          <Button
            disabled={run.isPending}
            label={t('common.cancel')}
            onPress={onClose}
            variant="secondary"
          />
          <Button
            disabled={offline}
            label={action.label}
            loading={run.isPending}
            onPress={() => void submit()}
            variant={action.variant ?? 'primary'}
          />
        </Row>
      }
      onClose={run.isPending ? undefined : onClose}
      title={action.label}
      visible
    >
      {offline ? (
        <Banner message={t('resource.actionsOffline', { actions: action.label })} tone="warning" />
      ) : null}
      {run.isError ? <Banner message={errorMessage(run.error)} tone="danger" /> : null}
      {action.message ? <Text>{action.message}</Text> : null}
      <FormProvider {...form}>
        <ResourceFields
          control={form.control}
          disabled={run.isPending}
          errors={form.formState.errors}
          fields={action.fields}
        />
      </FormProvider>
    </Modal>
  );
}
