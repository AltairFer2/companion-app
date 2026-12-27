import { NetworkError } from '@/core/api';
import type { FirebaseConfig } from '@/core/config';
import { ConfigError, getFirebaseConfig } from '@/core/config';
import type { DesktopBridge } from '@/core/desktop';
import { t } from '@/core/i18n';

import { emulatorGoogleIdToken, firebaseIdToken } from './firebaseIdentity';
import type { IdentityProvider } from './identity.types';
import { SignInCancelledError, SignInUnavailableError } from './identity.types';

const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** Con 32 bytes, el `code_verifier` mide 43 caracteres, el mínimo de PKCE (RFC 7636). */
const RANDOM_BYTES = 32;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function randomText(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(RANDOM_BYTES)));
}

async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function withQuery(url: string, query: Record<string, string>): string {
  return `${url}?${new URLSearchParams(query).toString()}`;
}

/**
 * Abre una página en el navegador del sistema y espera a que regrese a este equipo.
 * El `state` es de un solo intento: una respuesta ajena no lo termina.
 */
async function visitBrowser(
  desktop: DesktopBridge,
  pageFor: (redirectUri: string, state: string) => string,
): Promise<{ answer: URLSearchParams; redirectUri: string }> {
  const state = randomText();
  const redirectUri = await desktop.openCallback();
  const query = await desktop.waitForCallback(pageFor(redirectUri, state), state);
  if (query === null) {
    throw new SignInCancelledError();
  }
  return { answer: new URLSearchParams(query), redirectUri };
}

function requireDesktopClient({
  googleDesktopClientId,
  googleDesktopClientSecret,
}: FirebaseConfig) {
  if (!googleDesktopClientId) {
    throw new ConfigError(
      t('config.missingVariable', { name: 'EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_ID' }),
    );
  }
  if (!googleDesktopClientSecret) {
    throw new ConfigError(
      t('config.missingVariable', { name: 'EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_SECRET' }),
    );
  }
  return { id: googleDesktopClientId, secret: googleDesktopClientSecret };
}

/** Cambia el código por el token de Google. Solo sirve con el `code_verifier` de este intento. */
async function exchangeCode(form: Record<string, string>): Promise<string> {
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_URL, { method: 'POST', body: new URLSearchParams(form) });
  } catch (error) {
    throw new NetworkError(error);
  }
  const body = (await response.json().catch(() => null)) as { id_token?: unknown } | null;
  if (!response.ok || typeof body?.id_token !== 'string') {
    throw new SignInUnavailableError(t('auth.desktopTokenMissing'));
  }
  return body.id_token;
}

/** Google con el navegador del sistema, retorno local y PKCE (ADR 0002 de companion-api). */
async function googleAccount(desktop: DesktopBridge, config: FirebaseConfig): Promise<string> {
  const client = requireDesktopClient(config);
  const verifier = randomText();
  const challenge = await codeChallenge(verifier);
  const { answer, redirectUri } = await visitBrowser(desktop, (redirect_uri, state) =>
    withQuery(GOOGLE_AUTHORIZE_URL, {
      client_id: client.id,
      redirect_uri,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      prompt: 'select_account',
    }),
  );
  const code = answer.get('code');
  if (!code) {
    // Lo normal es `access_denied`: la persona no quiso entrar.
    throw new SignInCancelledError();
  }
  return exchangeCode({
    client_id: client.id,
    client_secret: client.secret,
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
}

/**
 * El emulador recorre el mismo camino de ida y vuelta por el navegador, pero no emite
 * códigos de Google ni dice qué cuenta se eligió en su página: se entra siempre con la
 * de prueba, como en Android.
 */
async function emulatorAccount(
  desktop: DesktopBridge,
  { apiKey, emulatorUrl, emulatorAccount: account }: FirebaseConfig,
): Promise<string> {
  if (!account) {
    throw new SignInUnavailableError(t('auth.emulatorAccountMissing'));
  }
  await visitBrowser(desktop, (redirectUri, state) =>
    withQuery(`${emulatorUrl}/emulator/auth/handler`, {
      apiKey,
      appName: 'desktop',
      authType: 'signInViaRedirect',
      providerId: 'google.com',
      redirectUrl: withQuery(redirectUri, { state }),
    }),
  );
  return emulatorGoogleIdToken(account);
}

/**
 * Inicio de sesión con Google en el escritorio. Nunca en la ventana de la app: Google
 * rechaza un navegador embebido y Firebase cargaría ahí código remoto.
 */
export function createDesktopIdentity(desktop: DesktopBridge): IdentityProvider {
  return {
    async signIn() {
      const config = getFirebaseConfig();
      const pickAccount = config.emulatorUrl ? emulatorAccount : googleAccount;
      return firebaseIdToken(config, await pickAccount(desktop, config));
    },
    // Ni Google ni Firebase conservan sesión en la app: no hay nada que cerrar.
    signOut: () => Promise.resolve(),
    cancel: () => desktop.cancelCallback(),
  };
}
