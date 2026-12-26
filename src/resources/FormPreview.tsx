import type { UseFormReturn } from 'react-hook-form';

import { ApiError, errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { Button, Modal, Row, useToast } from '@/ui';

import { useFormPreview } from './data';
import type { FormValues } from './formModel';
import { flattenFieldErrors, toRequestBody } from './formModel';
import { DocumentText } from './ResourceDocumentDialog';
import type { FieldConfig, FormPreviewConfig } from './types';

export interface FormPreviewProps {
  preview: FormPreviewConfig;
  form: UseFormReturn<FormValues>;
  /** Los campos que hoy se ven en el formulario. */
  fields: readonly FieldConfig[];
  disabled: boolean;
}

/** Botón que muestra cómo queda lo capturado, tal como está escrito y sin guardarlo. */
export function FormPreview({ preview, form, fields, disabled }: FormPreviewProps) {
  const { showToast } = useToast();
  const request = useFormPreview(preview);

  async function show() {
    if (!(await form.trigger([...preview.fields]))) {
      return;
    }
    const sent = fields.filter((field) => preview.fields.includes(field.name));
    request.mutate(toRequestBody(sent, form.getValues()), {
      onError: (error) => {
        showToast({ message: errorMessage(error), tone: 'danger' });
        if (!(error instanceof ApiError)) {
          return;
        }
        for (const [path, message] of Object.entries(flattenFieldErrors(error.fields))) {
          form.setError(path, { message });
        }
      },
    });
  }

  return (
    <>
      <Button
        disabled={disabled}
        icon={preview.icon}
        label={preview.label}
        loading={request.isPending}
        onPress={() => void show()}
        variant="secondary"
      />
      {request.data ? (
        <Modal
          footer={
            <Row justify="end">
              <Button label={t('common.close')} onPress={request.reset} variant="secondary" />
            </Row>
          }
          onClose={request.reset}
          title={preview.label}
          visible
        >
          <DocumentText text={request.data.text} />
        </Modal>
      ) : null}
    </>
  );
}
