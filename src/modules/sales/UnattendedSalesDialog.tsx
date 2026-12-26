import { useRef, useState } from 'react';

import { formatDateTime, formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import type { KeptRejection } from '@/core/sync';
import { StillSyncingError } from '@/core/sync';
import { Banner, Button, ConfirmDialog, Divider, Modal, Row, Stack, Text } from '@/ui';

import type { PaymentMethod } from './payments';
import { usePaymentMethods, useUnattendedActions, useUnattendedSales } from './saleData';
import { useSaleNotice } from './saleNotice';

/**
 * Quien puede cancelar una venta es también quien decide que una venta cobrada
 * que el servidor rechazó ya no se va a registrar.
 */
const ATTEND_PERMISSION = 'ventas.venta.cancelar';
/** Código con que la API rechaza una venta cuyo total no es el que se cobró. */
const TOTAL_MISMATCH = 'total_distinto';

function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

interface ChargedPayment {
  methodId: string | null;
  amount: string | null;
}

/** Lo que se cobró, leído de la venta tal como se mandó. */
function paymentsOf(rejection: KeptRejection): ChargedPayment[] {
  const { payments } = rejection.payload;
  return Array.isArray(payments)
    ? payments.map((payment: Record<string, unknown>) => ({
        methodId: textOf(payment.payment_method),
        amount: textOf(payment.amount),
      }))
    : [];
}

function reasonOf(rejection: KeptRejection): string {
  const server = textOf(rejection.data.total);
  const charged = textOf(rejection.data.expected_total);
  if (rejection.code === TOTAL_MISMATCH && server && charged) {
    return t('sales.unattended.totalMismatch', {
      server: formatMoney(server),
      charged: formatMoney(charged),
    });
  }
  return rejection.message || t('sales.unattended.noReason');
}

interface UnattendedSaleProps {
  rejection: KeptRejection;
  methods: readonly PaymentMethod[];
  canAttend: boolean;
  onRetry: () => void;
  onAttend: () => void;
}

/** Una venta rechazada: cuándo y cuánto se cobró, con qué se pagó y por qué no se registró. */
function UnattendedSale({ rejection, methods, canAttend, onRetry, onAttend }: UnattendedSaleProps) {
  const nameOf = (methodId: string | null) =>
    methods.find((method) => method.id === methodId)?.name ?? t('sales.unattended.unknownMethod');
  return (
    <Stack gap="sm" testID={`unattended-${rejection.id}`}>
      <Text weight="semibold">
        {t('sales.unattended.chargedAt', {
          date: formatDateTime(textOf(rejection.payload.occurred_at)),
        })}
      </Text>
      <Row justify="between">
        <Text tone="muted">{t('sales.unattended.total')}</Text>
        <Text tabular weight="bold">
          {formatMoney(textOf(rejection.payload.expected_total))}
        </Text>
      </Row>
      {paymentsOf(rejection).map((payment, index) => (
        // Los pagos de una venta guardada no cambian de orden: su posición los distingue.
        <Text key={index} size="sm" tone="muted">
          {t('sales.unattended.payment', {
            method: nameOf(payment.methodId),
            amount: formatMoney(payment.amount),
          })}
        </Text>
      ))}
      <Banner message={reasonOf(rejection)} tone="danger" />
      <Row gap="sm" justify="end" wrap>
        {canAttend ? (
          <Button label={t('sales.unattended.attend')} onPress={onAttend} variant="dangerGhost" />
        ) : null}
        <Button label={t('sales.unattended.retry')} onPress={onRetry} variant="secondary" />
      </Row>
      <Divider />
    </Stack>
  );
}

export interface UnattendedSalesDialogProps {
  onClose: () => void;
}

/**
 * Las ventas cobradas en este dispositivo que el servidor rechazó. Cada una se
 * puede reintentar, con el mismo identificador para que nunca quede dos veces, o
 * darse por atendida. Nada se borra: la constancia cambia de estado.
 */
export function UnattendedSalesDialog({ onClose }: UnattendedSalesDialogProps) {
  const can = usePermissions();
  const notify = useSaleNotice();
  const rejections = useUnattendedSales();
  const actions = useUnattendedActions();
  const methods = usePaymentMethods() ?? [];
  const [confirming, setConfirming] = useState<KeptRejection | null>(null);
  const [working, setWorking] = useState(false);
  // Un segundo toque llega antes de que los botones se vean ocupados.
  const busy = useRef(false);
  const canAttend = can(ATTEND_PERMISSION);

  const run = async (work: () => Promise<void>, done: string) => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setWorking(true);
    try {
      await work();
      notify({ message: done, tone: 'success' });
    } catch (error) {
      const message =
        error instanceof StillSyncingError
          ? t('sales.unattended.stillSyncing')
          : t('sales.unattended.failed');
      notify({ message, tone: 'danger' });
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  // Una ventana no se abre sobre otra: la confirmación toma el lugar de la lista.
  if (confirming && actions) {
    return (
      <ConfirmDialog
        confirmLabel={t('sales.unattended.attend')}
        loading={working}
        message={t('sales.unattended.attendMessage', {
          total: formatMoney(textOf(confirming.payload.expected_total)),
        })}
        onCancel={() => setConfirming(null)}
        onConfirm={() =>
          void run(() => actions.attend(confirming), t('sales.unattended.attended')).then(() =>
            setConfirming(null),
          )
        }
        testID="unattended-confirm"
        title={t('sales.unattended.attendTitle')}
        tone="danger"
        visible
      />
    );
  }

  return (
    <Modal onClose={onClose} testID="unattended-dialog" title={t('sales.unattended.title')} visible>
      <Stack gap="md">
        {rejections.length === 0 ? (
          <Text tone="muted">{t('sales.unattended.empty')}</Text>
        ) : (
          <Text tone="muted">{t('sales.unattended.help')}</Text>
        )}
        {rejections.length > 0 && !canAttend ? (
          <Banner message={t('sales.unattended.noPermission')} tone="info" />
        ) : null}
        {rejections.map((rejection) => (
          <UnattendedSale
            canAttend={canAttend}
            key={rejection.note}
            methods={methods}
            onAttend={() => setConfirming(rejection)}
            onRetry={() =>
              actions
                ? void run(() => actions.retry(rejection), t('sales.unattended.retried'))
                : undefined
            }
            rejection={rejection}
          />
        ))}
      </Stack>
    </Modal>
  );
}
