import { signInWithPopup, signOut } from 'firebase/auth';

import type { DesktopBridge } from '@/core/desktop';

import { SignInUnavailableError } from './identity.types';
import { createIdentityProvider } from './identity.web';

const mockGetDesktop = jest.fn<DesktopBridge | null, []>();
jest.mock('@/core/desktop', () => ({ getDesktop: () => mockGetDesktop() }));

jest.mock('@/core/config', () => ({
  getFirebaseConfig: () => ({ apiKey: 'clave', authDomain: 'localhost', projectId: 'demo' }),
}));

const mockInitializeAuth = jest.fn(() => ({ name: 'auth' }));
jest.mock('firebase/app', () => ({
  FirebaseError: class FirebaseError extends Error {},
  getApps: () => [],
  initializeApp: () => ({ name: 'app' }),
}));
jest.mock('firebase/auth', () => ({
  browserPopupRedirectResolver: {},
  GoogleAuthProvider: class {
    setCustomParameters = jest.fn();
  },
  initializeAuth: () => mockInitializeAuth(),
  inMemoryPersistence: {},
  signInWithPopup: jest.fn(() =>
    Promise.resolve({ user: { getIdToken: () => Promise.resolve('token-de-firebase') } }),
  ),
  signOut: jest.fn(() => Promise.resolve()),
}));

beforeEach(() => jest.clearAllMocks());

describe('identidad en el escritorio', () => {
  beforeEach(() => mockGetDesktop.mockReturnValue({ shellVersion: jest.fn() }));

  it('avisa que todavía no se puede iniciar sesión, sin tocar Firebase', async () => {
    const signIn = createIdentityProvider().signIn();

    await expect(signIn).rejects.toBeInstanceOf(SignInUnavailableError);
    await expect(signIn).rejects.toThrow('escritorio');
    expect(mockInitializeAuth).not.toHaveBeenCalled();
    expect(signInWithPopup).not.toHaveBeenCalled();
  });

  it('cerrar sesión tampoco carga Firebase', async () => {
    await createIdentityProvider().signOut();

    expect(mockInitializeAuth).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe('identidad en el navegador', () => {
  it('sigue entrando con la ventana emergente de Firebase', async () => {
    mockGetDesktop.mockReturnValue(null);

    await expect(createIdentityProvider().signIn()).resolves.toBe('token-de-firebase');
    expect(signInWithPopup).toHaveBeenCalledTimes(1);
  });
});
