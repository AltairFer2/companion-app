import { t } from '@/core/i18n';

import { Button } from '../actions/Button';
import { Text } from '../typography/Text';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  /**
   * Si se pasa, el diálogo pregunta y ofrece cancelar. Sin él es un aviso que
   * el usuario solo puede aceptar.
   */
  onCancel?: () => void;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` para acciones delicadas, como inactivar un registro. */
  tone?: 'primary' | 'danger';
  /** La confirmación está en curso: bloquea los botones y evita cerrar el diálogo. */
  loading?: boolean;
  testID?: string;
}

/** Diálogo genérico de confirmación y de aviso. */
export function ConfirmDialog({
  visible,
  title,
  message,
  onConfirm,
  onCancel,
  confirmLabel,
  cancelLabel = t('common.cancel'),
  tone = 'primary',
  loading = false,
  testID,
}: ConfirmDialogProps) {
  const defaultConfirmLabel = onCancel ? t('common.confirm') : t('common.accept');

  return (
    <Modal
      footer={
        <>
          {onCancel ? (
            <Button disabled={loading} label={cancelLabel} onPress={onCancel} variant="secondary" />
          ) : null}
          <Button
            label={confirmLabel ?? defaultConfirmLabel}
            loading={loading}
            onPress={onConfirm}
            variant={tone}
          />
        </>
      }
      onClose={loading ? undefined : onCancel}
      size="sm"
      testID={testID}
      title={title}
      visible={visible}
    >
      <Text>{message}</Text>
    </Modal>
  );
}
