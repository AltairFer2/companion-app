import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { errorMessage } from '@/core/api';
import { useSessionStore, useSessionSummary } from '@/core/auth';
import { t } from '@/core/i18n';
import { useLeaveGuard } from '@/core/sync';
import { Badge, Banner, Button, Card, Modal, Row, Stack, Text } from '@/ui';

import { BusinessRegistrationForm } from './BusinessRegistrationForm';

/** Al entrar a otro negocio se empieza desde su inicio, no en una pantalla del anterior. */
const HOME_PATH = '/';

/** Pasa la sesión a otro negocio y deja a la vista si no se pudo. */
function useBusinessChange() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function change(action: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      // Ningún dato del negocio anterior debe asomarse en el nuevo.
      queryClient.clear();
      await action();
      router.replace(HOME_PATH);
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, change, clearError: () => setError(null) };
}

/**
 * Los negocios de la persona: entra a otro sin volver a iniciar sesión, o
 * registra uno nuevo y queda como su propietaria.
 */
export function BusinessesCard() {
  const summary = useSessionSummary();
  const store = useSessionStore();
  const { busy, error, change, clearError } = useBusinessChange();
  // Si este negocio tiene cambios sin subir, antes de dejarlo se pregunta qué hacer con ellos.
  const leave = useLeaveGuard();
  const [adding, setAdding] = useState(false);

  if (!summary) {
    return null;
  }
  const currentId = summary.business.id;
  // Un resumen guardado antes de que la API diera la lista no la trae: queda solo el negocio actual.
  const businesses = (summary.businesses as typeof summary.businesses | undefined) ?? [
    { id: currentId, name: summary.business.name },
  ];

  function openAdd() {
    clearError();
    setAdding(true);
  }

  return (
    <Card gap="md" padding="lg" title={t('profile.businesses')}>
      <Text tone="muted">{t('profile.businessesHelp')}</Text>
      {error && !adding ? <Banner message={errorMessage(error)} tone="danger" /> : null}
      <Stack gap="sm">
        {businesses.map((business) => (
          <Row align="center" gap="sm" justify="between" key={business.id}>
            <Text weight={business.id === currentId ? 'semibold' : 'regular'}>{business.name}</Text>
            {business.id === currentId ? (
              <Badge label={t('profile.currentBusiness')} tone="success" />
            ) : (
              <Button
                accessibilityLabel={t('profile.enterBusinessNamed', { name: business.name })}
                disabled={busy}
                label={t('profile.enterBusiness')}
                onPress={() =>
                  leave('switch', () => void change(() => store.switchBusiness(business.id)))
                }
                size="sm"
                variant="secondary"
              />
            )}
          </Row>
        ))}
      </Stack>
      <Row>
        <Button
          disabled={busy}
          icon="plus"
          label={t('profile.addBusiness')}
          onPress={() => leave('switch', openAdd)}
          variant="secondary"
        />
      </Row>
      <Modal
        onClose={busy ? undefined : () => setAdding(false)}
        title={t('profile.addBusiness')}
        visible={adding}
      >
        <Stack gap="lg">
          <Text tone="muted">{t('profile.addBusinessHelp')}</Text>
          <BusinessRegistrationForm
            busy={busy}
            error={error}
            onSubmit={(business) => void change(() => store.addBusiness(business))}
            submitLabel={t('profile.addBusinessSubmit')}
          />
        </Stack>
      </Modal>
    </Card>
  );
}
