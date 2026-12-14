import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { errorMessage, fieldMessages } from '@/core/api';
import { useApi } from '@/core/auth';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import { Banner, Button, Modal, Row, Stack, TextField } from '@/ui';

import { resourceKeys } from './data';
import type { QuickCreateConfig, ResourceRow } from './types';

export interface QuickCreateProps {
  config: QuickCreateConfig;
  /** Ruta en la API del recurso donde nace la opción: `/categories/`. */
  path: string;
  disabled?: boolean;
  /** Recibe el id de la opción recién creada, cuando ya está en la lista de opciones. */
  onCreated: (id: string) => void;
}

/**
 * Botón que crea una opción con solo su nombre, sin salir del formulario que
 * la necesita. Sin el permiso para crearla no dibuja nada.
 */
export function QuickCreate({ config, path, disabled = false, onCreated }: QuickCreateProps) {
  const api = useApi();
  const can = usePermissions();
  const queryClient = useQueryClient();
  const [visible, setVisible] = useState(false);
  const [name, setName] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const create = useMutation({
    mutationFn: (newName: string) => api.post<ResourceRow>(path, { name: newName }),
    // Se espera a que la lista de opciones se refresque: así la nueva ya se puede elegir.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resourceKeys.all(path) }),
  });

  if (!can(config.permission)) {
    return null;
  }

  const trimmedName = name.trim();
  const nameError =
    fieldMessages(create.error).name ??
    (submitted && !trimmedName ? t('form.required') : undefined);

  function open() {
    setName('');
    setSubmitted(false);
    create.reset();
    setVisible(true);
  }

  function submit() {
    setSubmitted(true);
    if (!trimmedName) {
      return;
    }
    create.mutate(trimmedName, {
      onSuccess: (created) => {
        setVisible(false);
        if (created.id !== undefined) {
          onCreated(created.id);
        }
      },
    });
  }

  return (
    <>
      <Row>
        <Button
          disabled={disabled}
          icon="plus"
          label={config.label}
          onPress={open}
          size="sm"
          variant="ghost"
        />
      </Row>
      <Modal
        footer={
          <Row gap="sm" justify="end">
            <Button
              disabled={create.isPending}
              label={t('common.cancel')}
              onPress={() => setVisible(false)}
              variant="secondary"
            />
            <Button
              label={t('resource.quickCreate.save')}
              loading={create.isPending}
              onPress={submit}
            />
          </Row>
        }
        onClose={create.isPending ? undefined : () => setVisible(false)}
        size="sm"
        title={config.label}
        visible={visible}
      >
        <Stack gap="md">
          {create.isError && !nameError ? (
            <Banner message={errorMessage(create.error)} tone="danger" />
          ) : null}
          <TextField
            autoFocus
            disabled={create.isPending}
            error={nameError}
            label={t('field.name')}
            maxLength={config.maxLength}
            onChangeText={setName}
            onSubmit={submit}
            required
            value={name}
          />
        </Stack>
      </Modal>
    </>
  );
}
