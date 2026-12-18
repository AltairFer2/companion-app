import type { ReactNode } from 'react';
import { useState } from 'react';

import type { BusinessRegistration } from '@/core/api';
import { errorMessage, fieldMessages } from '@/core/api';
import { catalogOptions, useCatalogs } from '@/core/catalogs';
import { t } from '@/core/i18n';
import { Banner, Button, LoadingState, Select, Stack, TextField } from '@/ui';

/** Límite que ya valida la API; repetirlo aquí avisa antes de enviar. */
const BUSINESS_NAME_MAX_LENGTH = 120;
/** Zona del centro del país, la misma que la API aplica si no se indica otra. */
const DEFAULT_TIME_ZONE_ID = 1;

export interface BusinessRegistrationFormProps {
  submitLabel: string;
  onSubmit: (business: BusinessRegistration) => void;
  busy: boolean;
  /** Error del último envío: los de cada campo se muestran junto a él. */
  error: unknown;
  /** Lo que va debajo del botón de enviar, como «Usar otra cuenta». */
  secondaryAction?: ReactNode;
}

/**
 * Datos para registrar un negocio: nombre, giro y zona horaria. El giro decide
 * con qué categorías nace su catálogo. Lo usan el primer acceso y quien agrega
 * otro negocio con la sesión abierta.
 */
export function BusinessRegistrationForm({
  submitLabel,
  onSubmit,
  busy,
  error,
  secondaryAction,
}: BusinessRegistrationFormProps) {
  const catalogs = useCatalogs();
  const [name, setName] = useState('');
  const [businessTypeId, setBusinessTypeId] = useState<number | null>(null);
  const [timeZoneId, setTimeZoneId] = useState<number | null>(DEFAULT_TIME_ZONE_ID);
  const [submitted, setSubmitted] = useState(false);

  if (catalogs.isPending) {
    return <LoadingState />;
  }

  const serverErrors = fieldMessages(error);
  const required = t('form.required');
  const trimmedName = name.trim();

  function submit() {
    setSubmitted(true);
    if (!trimmedName || businessTypeId === null || timeZoneId === null) {
      return;
    }
    onSubmit({ name: trimmedName, business_type_id: businessTypeId, time_zone_id: timeZoneId });
  }

  return (
    <Stack gap="lg">
      {catalogs.isError ? <Banner message={errorMessage(catalogs.error)} tone="danger" /> : null}
      {error ? <Banner message={errorMessage(error)} tone="danger" /> : null}
      <TextField
        error={serverErrors.name ?? (submitted && !trimmedName ? required : undefined)}
        label={t('auth.register.name')}
        maxLength={BUSINESS_NAME_MAX_LENGTH}
        onChangeText={setName}
        required
        value={name}
      />
      <Select
        error={
          serverErrors.business_type_id ??
          (submitted && businessTypeId === null ? required : undefined)
        }
        helpText={t('auth.register.businessTypeHelp')}
        label={t('auth.register.businessType')}
        onChange={setBusinessTypeId}
        options={catalogOptions(catalogs.data, 'business_types')}
        required
        value={businessTypeId}
      />
      <Select
        error={
          serverErrors.time_zone_id ?? (submitted && timeZoneId === null ? required : undefined)
        }
        helpText={t('auth.register.timeZoneHelp')}
        label={t('auth.register.timeZone')}
        onChange={setTimeZoneId}
        options={catalogOptions(catalogs.data, 'time_zones')}
        required
        value={timeZoneId}
      />
      <Stack gap="sm">
        <Button label={submitLabel} loading={busy} onPress={submit} size="lg" />
        {secondaryAction}
      </Stack>
    </Stack>
  );
}
