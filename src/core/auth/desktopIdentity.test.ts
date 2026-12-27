/** @jest-environment node */
import { createHash } from 'node:crypto';

import { GoogleAuthProvider, initializeAuth, signInWithCredential, signOut } from 'firebase/auth';

import { NetworkError } from '@/core/api';
import type { FirebaseConfig } from '@/core/config';
import { ConfigError } from '@/core/config';
import { createFakeDesktop } from '@/core/testing/desktop';

import { createDesktopIdentity } from './desktopIdentity';
import { SignInCancelledError, SignInUnavailableError } from './identity.types';

const mockGetFirebaseConfig = jest.fn<FirebaseConfig, []>();
jest.mock('@/core/config', () => ({
  ...jest.requireActual<object>('@/core/config'),
  getFirebaseConfig: () => mockGetFirebaseConfig(),
}));
jest.mock('firebase/app', () => ({
  FirebaseError: class FirebaseError extends Error {},
  getApps: () => [],
  initializeApp: () => ({ name: 'app' }),
}));
jest.mock('firebase/auth', () => ({
  GoogleAuthProvider: { credential: jest.fn((idToken: string) => ({ idToken })) },
  connectAuthEmulator: jest.fn(),
  initializeAuth: jest.fn(() => ({ name: 'auth' })),
  inMemoryPersistence: { type: 'NONE' },
  signInWithCredential: jest.fn(async () => ({
    user: { getIdToken: async () => 'token-de-firebase' },
  })),
  signOut: jest.fn(async () => undefined),
}));

const REAL: FirebaseConfig = {
  apiKey: 'clave-publica',
  authDomain: 'proyecto.firebaseapp.com',
  projectId: 'proyecto',
  googleDesktopClientId: '123-pc.apps.googleusercontent.com',
  googleDesktopClientSecret: 'clave-del-programa',
};
const EMULATOR: FirebaseConfig = {
  apiKey: 'clave-del-emulador',
  authDomain: 'localhost',
  projectId: 'demo-companion',
  emulatorUrl: 'http://127.0.0.1:9099',
  emulatorAccount: 'prueba@example.com',
};
const REDIRECT = 'http://127.0.0.1:50000/';

const doFetch = jest.fn();
const originalFetch = globalThis.fetch;

function answerToken(status: number, body: unknown) {
  doFetch.mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

function setup(config: FirebaseConfig) {
  mockGetFirebaseConfig.mockReturnValue(config);
  const desktop = createFakeDesktop();
  return { desktop, identity: createDesktopIdentity(desktop) };
}

/** Los datos de la página que se abrió en el navegador, en ese intento. */
function visited(desktop: ReturnType<typeof createFakeDesktop>, attempt = 0) {
  const [address, state] = desktop.waitForCallback.mock.calls[attempt];
  const url = new URL(address);
  return {
    page: url.origin + url.pathname,
    query: Object.fromEntries(url.searchParams),
    state,
  };
}

function sentForm(attempt = 0): Record<string, string> {
  const [, init] = doFetch.mock.calls[attempt] as [string, { body: URLSearchParams }];
  return Object.fromEntries(init.body);
}

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.fetch = doFetch;
  answerToken(200, { id_token: 'token-de-google' });
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

describe('Google con el navegador del sistema', () => {
  it('pide el código con PKCE y lo cambia por el token de Firebase', async () => {
    const { desktop, identity } = setup(REAL);

    await expect(identity.signIn()).resolves.toBe('token-de-firebase');

    const { page, query, state } = visited(desktop);
    expect(page).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(query).toEqual({
      client_id: '123-pc.apps.googleusercontent.com',
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge: expect.any(String),
      code_challenge_method: 'S256',
      state,
      prompt: 'select_account',
    });
    expect(doFetch).toHaveBeenCalledWith(
      'https://oauth2.googleapis.com/token',
      expect.objectContaining({ method: 'POST' }),
    );
    const form = sentForm();
    expect(form).toEqual({
      client_id: '123-pc.apps.googleusercontent.com',
      client_secret: 'clave-del-programa',
      code: 'codigo-1',
      code_verifier: expect.stringMatching(/^[\w-]{43}$/),
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT,
    });
    // Google comprueba esto mismo: el código solo le sirve a quien lo pidió.
    expect(query.code_challenge).toBe(
      createHash('sha256').update(form.code_verifier).digest('base64url'),
    );
    expect(GoogleAuthProvider.credential).toHaveBeenCalledWith('token-de-google');
    // Sin la ventana emergente, que carga código remoto, y sin conservar la sesión.
    expect(initializeAuth).toHaveBeenCalledWith(expect.anything(), {
      persistence: { type: 'NONE' },
    });
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('el código secreto nunca va al navegador y cada intento usa los suyos', async () => {
    const { desktop, identity } = setup(REAL);
    await identity.signIn();
    answerToken(200, { id_token: 'token-de-google' });
    await identity.signIn();

    const [first, second] = [visited(desktop, 0), visited(desktop, 1)];
    expect(first.state).toMatch(/^[\w-]{43}$/);
    expect(first.state).not.toBe(second.state);
    expect(first.query.code_challenge).not.toBe(second.query.code_challenge);
    expect(sentForm(0).code_verifier).not.toBe(sentForm(1).code_verifier);
    expect(Object.values(first.query)).not.toContain(sentForm(0).code_verifier);
    expect(Object.values(first.query)).not.toContain('clave-del-programa');
  });

  it.each([
    ['cancela o tarda de más', null],
    ['no acepta en Google', 'error=access_denied&state=x'],
  ])('si la persona %s no es un error que mostrar', async (_case, query) => {
    const { desktop, identity } = setup(REAL);
    desktop.waitForCallback.mockResolvedValue(query);

    await expect(identity.signIn()).rejects.toBeInstanceOf(SignInCancelledError);
    expect(doFetch).not.toHaveBeenCalled();
    expect(signInWithCredential).not.toHaveBeenCalled();
  });

  it.each([
    ['rechaza el código', 400, { error: 'invalid_grant', id_token: 'no-cuenta' }],
    ['no entrega la identidad', 200, { access_token: 'otro' }],
  ])('si Google %s lo explica y no sigue con Firebase', async (_case, status, body) => {
    const { identity } = setup(REAL);
    answerToken(status, body);

    await expect(identity.signIn()).rejects.toBeInstanceOf(SignInUnavailableError);
    expect(signInWithCredential).not.toHaveBeenCalled();
  });

  it('sin red al cambiar el código, el error es de conexión', async () => {
    const { identity } = setup(REAL);
    doFetch.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(identity.signIn()).rejects.toBeInstanceOf(NetworkError);
  });

  it.each([
    ['EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_ID', { googleDesktopClientId: undefined }],
    ['EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_SECRET', { googleDesktopClientSecret: undefined }],
  ])('sin %s lo dice y no abre el navegador', async (name, missing) => {
    const { desktop, identity } = setup({ ...REAL, ...missing });
    const signIn = identity.signIn();

    await expect(signIn).rejects.toBeInstanceOf(ConfigError);
    await expect(signIn).rejects.toThrow(name);
    expect(desktop.openCallback).not.toHaveBeenCalled();
  });
});

describe('emulador de Firebase', () => {
  it('va y vuelve por el navegador y entra con la cuenta de prueba, sin tocar Google', async () => {
    const { desktop, identity } = setup(EMULATOR);

    await expect(identity.signIn()).resolves.toBe('token-de-firebase');

    const { page, query, state } = visited(desktop);
    expect(page).toBe('http://127.0.0.1:9099/emulator/auth/handler');
    expect(query).toMatchObject({ apiKey: 'clave-del-emulador', providerId: 'google.com' });
    expect(query.redirectUrl).toBe(`${REDIRECT}?state=${state}`);
    expect(doFetch).not.toHaveBeenCalled();
    const [[idToken]] = jest.mocked(GoogleAuthProvider.credential).mock.calls;
    expect(JSON.parse(idToken as string)).toMatchObject({ email: 'prueba@example.com' });
  });

  it('si la persona cancela no entra', async () => {
    const { desktop, identity } = setup(EMULATOR);
    desktop.waitForCallback.mockResolvedValue(null);

    await expect(identity.signIn()).rejects.toBeInstanceOf(SignInCancelledError);
    expect(signInWithCredential).not.toHaveBeenCalled();
  });

  it('sin cuenta de prueba avisa qué falta y no abre el navegador', async () => {
    const { desktop, identity } = setup({ ...EMULATOR, emulatorAccount: undefined });

    await expect(identity.signIn()).rejects.toBeInstanceOf(SignInUnavailableError);
    expect(desktop.openCallback).not.toHaveBeenCalled();
  });
});

it('cancelar avisa al escritorio, y salir no toca Firebase', async () => {
  const { desktop, identity } = setup(REAL);

  await identity.cancel?.();
  await identity.signOut();

  expect(desktop.cancelCallback).toHaveBeenCalledTimes(1);
  expect(signOut).not.toHaveBeenCalled();
});
