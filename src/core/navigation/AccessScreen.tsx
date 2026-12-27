import { useState } from 'react';

import type { NamedReference } from '@/core/api';
import { errorMessage } from '@/core/api';
import { SignInUnavailableError, useSession, useSessionStore } from '@/core/auth';
import { ConfigError } from '@/core/config';
import { t } from '@/core/i18n';
import { BusinessRegistrationForm } from '@/core/settings';
import type { AuthHighlight } from '@/ui';
import {
  AuthLayout,
  Banner,
  Button,
  GoogleButton,
  Heading,
  LoadingState,
  Stack,
  Text,
  ThemeToggle,
} from '@/ui';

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

/**
 * Los avisos de que Google no está disponible en el equipo y los errores de
 * configuración, que se validan al iniciar sesión, traen su propio texto.
 */
function signInErrorMessage(error: unknown): string {
  return error instanceof SignInUnavailableError || error instanceof ConfigError
    ? error.message
    : errorMessage(error);
}

interface SignInCardProps {
  notice?: string;
  /** Cambios sin subir que la sesión anterior dejó guardados en este equipo. */
  keptChanges?: number;
}

function SignInCard({ notice, keptChanges = 0 }: SignInCardProps) {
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
      {keptChanges > 0 ? (
        <Banner
          message={t('auth.keptChanges', { count: keptChanges })}
          testID="access-kept-changes"
          tone="warning"
        />
      ) : null}
      <GoogleButton
        label={t('auth.signInWithGoogle')}
        loading={busy}
        onPress={() => void run(() => store.signInWithGoogle())}
      />
      {busy && store.canCancelSignIn ? (
        <Stack gap="sm">
          <Text tone="muted">{t('auth.desktopWaiting')}</Text>
          <Button
            label={t('common.cancel')}
            onPress={() => void store.cancelSignIn()}
            variant="ghost"
          />
        </Stack>
      ) : null}
    </Stack>
  );
}

function RegisterBusinessCard() {
  const store = useSessionStore();
  const { busy, error, run } = useSessionAction();

  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Heading level={2}>{t('auth.register.title')}</Heading>
        <Text tone="muted">{t('auth.register.subtitle')}</Text>
      </Stack>
      <BusinessRegistrationForm
        busy={busy}
        error={error}
        onSubmit={(business) => void run(() => store.registerBusiness(business))}
        secondaryAction={
          <Button
            disabled={busy}
            label={t('auth.useAnotherAccount')}
            onPress={() => void store.cancelPendingSignIn()}
            variant="ghost"
          />
        }
        submitLabel={t('auth.register.submit')}
      />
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
      {session.status === 'signedOut' ? (
        <SignInCard keptChanges={session.keptChanges} notice={session.notice} />
      ) : null}
      {session.status === 'registrationRequired' ? <RegisterBusinessCard /> : null}
      {session.status === 'businessSelectionRequired' ? (
        <SelectBusinessCard businesses={session.businesses} />
      ) : null}
    </AuthLayout>
  );
}
