import { errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { Button, ErrorState, LoadingState, Modal, Row, Stack, Text } from '@/ui';

import { useResourceDocument } from './data';
import type { ResourceConfig, ResourceDocumentConfig } from './types';

/** Un tramo `*así*` es negrita, como lo marca WhatsApp. */
const EMPHASIS = /(\*[^*\n]+\*)/;

function DocumentLine({ line }: { line: string }) {
  if (line.trim() === '') {
    return <Text> </Text>;
  }
  return (
    <Text>
      {line.split(EMPHASIS).map((part, index) =>
        EMPHASIS.test(part) ? (
          <Text key={index} weight="semibold">
            {part.slice(1, -1)}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
}

/** El texto de un documento, renglón por renglón y con sus negritas, como lo recibe el cliente. */
export function DocumentText({ text }: { text: string }) {
  return (
    <Stack gap="xs" testID="resource-document">
      {text.split('\n').map((line, index) => (
        <DocumentLine key={index} line={line} />
      ))}
    </Stack>
  );
}

export interface ResourceDocumentDialogProps {
  config: ResourceConfig<any>;
  document: ResourceDocumentConfig;
  id: string;
  onClose: () => void;
}

/** Muestra un texto que arma la API, como el ticket de un crédito, tal como lo recibe el cliente. */
export function ResourceDocumentDialog({
  config,
  document,
  id,
  onClose,
}: ResourceDocumentDialogProps) {
  const content = useResourceDocument(config, id, document.key);

  return (
    <Modal
      footer={
        <Row justify="end">
          <Button label={t('common.close')} onPress={onClose} variant="secondary" />
        </Row>
      }
      onClose={onClose}
      title={document.label}
      visible
    >
      {content.isPending ? <LoadingState /> : null}
      {content.isError ? (
        <ErrorState message={errorMessage(content.error)} onRetry={() => void content.refetch()} />
      ) : null}
      {content.data ? <DocumentText text={content.data.text} /> : null}
    </Modal>
  );
}
