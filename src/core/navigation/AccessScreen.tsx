import { useState } from 'react';

import type { BusinessRegistration, NamedReference } from '@/core/api';
import { errorMessage, fieldMessages } from '@/core/api';
import { SignInUnavailableError, useSession, useSessionStore } from '@/core/auth';
import { catalogOptions, useCatalogs } from '@/core/catalogs';
import { t } from '@/core/i18n';
import type { AuthHighlight } from '@/ui';
import {
  AuthLayout,
  Banner,
  Button,
  GoogleButton,
  Heading,
  LoadingState,
  Select,
  Stack,
  Text,
  TextField,
  ThemeToggle,
} from '@/ui';

const BUSINESS_NAME_MAX_LENGTH = 120;
/** Zona del centro del país, la misma que la API aplica si no se indica otra. */
const DEFAULT_TIME_ZONE_ID = 1;

/** Lo que la app ofrece, en el panel de marca del inicio de sesión. */
const HIGHLIGHTS: readonly AuthHighlight[] = [
  { icon: 'wifi-off', label: t('auth.highlight.offline') },
  { icon: 'package-variant-closed', label: t('auth.highlight.inventory') },
  { icon: 'monitor-cellphone', label: t('auth.highlight.devices') },
];

/** Corre una acción de la sesión y guarda su error para mostrarlo en pantalla. */
function useSessionAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}

/** El aviso de que Google aún no está disponible en la plataforma trae su propio texto. */
function signInErrorMessage(error: unknown): string {
  return error instanceof SignInUnavailableError ? error.message : errorMessage(error);
}

function SignInCard({ notice }: { notice?: string }) {
  const store = useSessionStore();
  const { busy, error, run } = useSessionAction();
  const message = error ? signInErrorMessage(error) : notice;

  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Heading level={2}>{t('auth.signInTitle')}</Heading>
        <Text tone="muted">{t('auth.signInHelp')}</Text>
      </Stack>
      {message ? <Banner message={message} tone={error ? 'danger' : 'warning'} /> : null}
      <GoogleButton
        label={t('auth.signInWithGoogle')}
        loading={busy}
        onPress={() => void run(() => store.signInWithGoogle())}
      />
    </Stack>
  );
}

function RegisterBusinessCard() {
  const store = useSessionStore();
  const { busy, error, run } = useSessionAction();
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
    const business: BusinessRegistration = {
      name: trimmedName,
      business_type_id: businessTypeId,
      time_zone_id: timeZoneId,
    };
    void run(() => store.registerBusiness(business));
  }

  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Heading level={2}>{t('auth.register.title')}</Heading>
        <Text tone="muted">{t('auth.register.subtitle')}</Text>
      </Stack>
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
        <Button label={t('auth.register.submit')} loading={busy} onPress={submit} size="lg" />
        <Button
          disabled={busy}
          label={t('auth.useAnotherAccount')}
          onPress={() => void store.cancelPendingSignIn()}
          variant="ghost"
        />
      </Stack>
    </Stack>
  );
}

function SelectBusinessCard({ businesses }: { businesses: NamedReference[] }) {
  const store = useSessionStore();
  const { busy, error, run } = useSessionAction();

  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Heading level={2}>{t('auth.select.title')}</Heading>
        <Text tone="muted">{t('auth.select.subtitle')}</Text>
      </Stack>
      {error ? <Banner message={errorMessage(error)} tone="danger" /> : null}
      <Stack gap="sm">
        {businesses.map((business) => (
          <Button
            disabled={busy}
            icon="storefront-outline"
            key={business.id}
            label={business.name}
            onPress={() => void run(() => store.selectBusiness(business.id))}
            variant="secondary"
          />
        ))}
      </Stack>
      <Button
        disabled={busy}
        label={t('auth.useAnotherAccount')}
        onPress={() => void store.cancelPendingSignIn()}
        variant="ghost"
      />
    </Stack>
  );
}

/**
 * Puerta de entrada: inicio de sesión con Google y, cuando la API lo pide,
 * registro del negocio o elección de a cuál entrar.
 */
export function AccessScreen() {
  const session = useSession();

  return (
    <AuthLayout
      actions={<ThemeToggle />}
      footnote={t('auth.secureNote')}
      highlights={HIGHLIGHTS}
      tagline={t('auth.tagline')}
    >
      {session.status === 'restoring' ? <LoadingState /> : null}
      {session.status === 'signedOut' ? <SignInCard notice={session.notice} /> : null}
      {session.status === 'registrationRequired' ? <RegisterBusinessCard /> : null}
      {session.status === 'businessSelectionRequired' ? (
        <SelectBusinessCard businesses={session.businesses} />
      ) : null}
    </AuthLayout>
  );
}
