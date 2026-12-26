import { useState } from 'react';

import { errorMessage, fieldMessages } from '@/core/api';
import { useSessionStore, useSessionSummary } from '@/core/auth';
import { t } from '@/core/i18n';
import { Banner, Button, Modal, Select, Stack, TextField } from '@/ui';

import { useSaleNotice } from './saleNotice';

/** Límites del contrato de la API para un dispositivo. */
const NAME_MAX = 100;
const SERIES_MAX = 10;

type Phase =
  | { kind: 'editing'; error?: string; fields?: Record<string, string> }
  | { kind: 'saving' }
  /** El equipo ya está enrolado; falta que la sesión quede ligada a él. */
  | { kind: 'linkPending' };

export interface DeviceSetupDialogProps {
  onClose: () => void;
}

/**
 * Lo mínimo para vender desde este equipo: enrolarlo como dispositivo de una
 * sucursal, con la serie de sus folios. La lista de dispositivos y su
 * revocación tienen su propia pantalla, en la configuración.
 */
export function DeviceSetupDialog({ onClose }: DeviceSetupDialogProps) {
  const store = useSessionStore();
  const branches = useSessionSummary()?.branches ?? [];
  const notify = useSaleNotice();
  const [name, setName] = useState('');
  const [series, setSeries] = useState('');
  // Con una sola sucursal no hay nada que elegir.
  const [branchId, setBranchId] = useState<string | null>(
    branches.length === 1 ? (branches[0]?.id ?? null) : null,
  );
  const [phase, setPhase] = useState<Phase>({ kind: 'editing' });

  const finish = (linked: boolean) => {
    if (!linked) {
      setPhase({ kind: 'linkPending' });
      return;
    }
    notify({ message: t('sales.device.ready'), tone: 'success' });
    onClose();
  };

  const submit = async () => {
    setPhase({ kind: 'saving' });
    try {
      finish(
        phase.kind === 'linkPending'
          ? await store.linkDevice()
          : await store.enrollDevice({
              name: name.trim(),
              branchId: branchId ?? '',
              series: series.trim(),
            }),
      );
    } catch (error) {
      setPhase({ kind: 'editing', error: errorMessage(error), fields: fieldMessages(error) });
    }
  };

  const fields = phase.kind === 'editing' ? phase.fields : undefined;
  const linkPending = phase.kind === 'linkPending';
  const incomplete = !name.trim() || !series.trim() || branchId === null;

  return (
    <Modal
      footer={
        <Stack grow>
          <Button
            disabled={!linkPending && incomplete}
            label={linkPending ? t('sales.device.retry') : t('sales.device.submit')}
            loading={phase.kind === 'saving'}
            onPress={() => void submit()}
            size="lg"
          />
        </Stack>
      }
      onClose={onClose}
      testID="device-setup"
      title={t('sales.device.title')}
      visible
    >
      {linkPending ? (
        <Banner message={t('sales.device.linkPending')} tone="warning" />
      ) : (
        <Stack gap="md">
          {phase.kind === 'editing' && phase.error ? (
            <Banner message={phase.error} tone="danger" />
          ) : null}
          <TextField
            error={fields?.name}
            helpText={t('sales.device.nameHelp')}
            label={t('sales.device.name')}
            maxLength={NAME_MAX}
            onChangeText={setName}
            required
            value={name}
          />
          <Select
            error={fields?.branch_id}
            label={t('sales.device.branch')}
            onChange={setBranchId}
            options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}
            required
            value={branchId}
          />
          <TextField
            error={fields?.series}
            helpText={t('sales.device.seriesHelp')}
            label={t('sales.device.series')}
            maxLength={SERIES_MAX}
            onChangeText={setSeries}
            required
            value={series}
          />
        </Stack>
      )}
    </Modal>
  );
}
