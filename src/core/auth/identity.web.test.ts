import { signInWithPopup } from 'firebase/auth';

import type { DesktopBridge } from '@/core/desktop';
import { createFakeDesktop } from '@/core/testing/desktop';

import { createIdentityProvider } from './identity.web';

const mockGetDesktop = jest.fn<DesktopBridge | null, []>();
jest.mock('@/core/desktop', () => ({ getDesktop: () => mockGetDesktop() }));

jest.mock('@/core/config', () => ({
  getFirebaseConfig: () => ({
    apiKey: 'clave',
    authDomain: 'localhost',
    projectId: 'demo',
    googleDesktopClientId: 'cliente',
    googleDesktopClientSecret: 'clave-del-programa',
  }),
}));

const mockInitializeAuth = jest.fn((..._args: unknown[]) => ({ name: 'auth' }));
jest.mock('firebase/app', () => ({
  FirebaseError: class FirebaseError extends Error {},
  getApps: () => [],
  initializeApp: () => ({ name: 'app' }),
}));
jest.mock('firebase/auth', () => ({
  browserPopupRedirectResolver: 'emergente',
  GoogleAuthProvider: class {
    setCustomParameters = jest.fn();
  },
  initializeAuth: (...args: unknown[]) => mockInitializeAuth(...args),
  inMemoryPersistence: {},
  signInWithPopup: jest.fn(() =>
    Promise.resolve({ user: { getIdToken: () => Promise.resolve('token-de-firebase') } }),
  ),
  signOut: jest.fn(() => Promise.resolve()),
}));

beforeEach(() => jest.clearAllMocks());

it('en el escritorio usa el navegador del sistema, nunca la ventana emergente', async () => {
  const desktop = createFakeDesktop();
  desktop.waitForCallback.mockResolvedValue(null);
  mockGetDesktop.mockReturnValue(desktop);

  await expect(createIdentityProvider().signIn()).rejects.toThrow('sign-in-cancelled');

  expect(desktop.waitForCallback).toHaveBeenCalledTimes(1);
  expect(mockInitializeAuth).not.toHaveBeenCalled();
  expect(signInWithPopup).not.toHaveBeenCalled();
});

describe('identidad en el navegador', () => {
  it('sigue entrando con la ventana emergente de Firebase', async () => {
    mockGetDesktop.mockReturnValue(null);
    const identity = createIdentityProvider();

    await expect(identity.signIn()).resolves.toBe('token-de-firebase');
    expect(signInWithPopup).toHaveBeenCalledTimes(1);
    expect(mockInitializeAuth).toHaveBeenCalledWith(expect.anything(), {
      persistence: {},
      popupRedirectResolver: 'emergente',
    });
    expect(identity.cancel).toBeUndefined();
  });
});
