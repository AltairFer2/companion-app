import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

import type { ImportField, ImportRow } from '@/core/api';
import { t } from '@/core/i18n';
import { Banner, Button, Modal, Row, Text } from '@/ui';

import type { FormValues } from './formModel';
import { buildSchema, toFormValues } from './formModel';
import type { RowOverrides } from './importCorrections';
import { changedValues, correctionFields } from './importCorrections';
import { ResourceFields } from './ResourceFields';

/** Identifica la ventana en las pruebas: sus campos se llaman igual que los de las columnas. */
export const IMPORT_ROW_DIALOG_ID = 'import-row-dialog';

export interface ImportRowDialogProps {
  fields: readonly ImportField[];
  row: ImportRow;
  /** Los datos de la fila con las correcciones que ya tiene. */
  values: Readonly<RowOverrides>;
  /** Recibe solo lo que cambió. */
  onApply: (changes: RowOverrides) => void;
  onClose: () => void;
}

/**
 * Corrige una fila del archivo antes de importarla: el precio que falta, si es
 * producto o servicio, su categoría o su marca. El archivo no se modifica.
 */
export function ImportRowDialog({ fields, row, values, onApply, onClose }: ImportRowDialogProps) {
  const configs = useMemo(() => correctionFields(fields, values), [fields, values]);
  const schema = useMemo(() => buildSchema(configs), [configs]);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(configs, values),
  });

  const apply = form.handleSubmit((formValues) => {
    onApply(changedValues(configs, values, formValues));
    onClose();
  });

  return (
    <Modal
      footer={
        <Row gap="sm" justify="end">
          <Button label={t('common.cancel')} onPress={onClose} variant="secondary" />
          <Button label={t('resource.importCorrectApply')} onPress={() => void apply()} />
        </Row>
      }
      onClose={onClose}
      testID={IMPORT_ROW_DIALOG_ID}
      title={t('resource.importCorrectTitle', { row: row.row, title: row.title })}
      visible
    >
      {row.action === 'failed' ? <Banner message={row.message} tone="danger" /> : null}
      <Text tone="muted">{t('resource.importCorrectHelp')}</Text>
      <FormProvider {...form}>
        <ResourceFields control={form.control} errors={form.formState.errors} fields={configs} />
      </FormProvider>
    </Modal>
  );
}
