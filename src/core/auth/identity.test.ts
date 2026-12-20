import type { FirebaseConfig } from '@/core/config';

import type { IdentityProvider } from './identity.types';

const mockAuth = { name: 'auth-del-emulador' };
const mockUser = { getIdToken: jest.fn(() => Promise.resolve('token-de-firebase')) };
const mockGetFirebaseConfig = jest.fn<FirebaseConfig, []>();

jest.mock('@/core/config', () => ({ getFirebaseConfig: () => mockGetFirebaseConfig() }));

jest.mock('firebase/app', () => ({
  FirebaseError: class FirebaseError extends Error {},
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(() => ({ name: 'app' })),
}));

jest.mock('firebase/auth', () => ({
  connectAuthEmulator: jest.fn(),
  getAuth: jest.fn(),
  GoogleAuthProvider: { credential: jest.fn((idToken: string) => ({ idToken })) },
  initializeAuth: jest.fn(() => mockAuth),
  inMemoryPersistence: { type: 'NONE' },
  signInWithCredential: jest.fn(() => Promise.resolve({ user: mockUser })),
  signOut: jest.fn(() => Promise.resolve()),
}));

interface FirebaseAuthMock {
  connectAuthEmulator: jest.Mock;
  GoogleAuthProvider: { credential: jest.Mock };
  initializeAuth: jest.Mock;
  signInWithCredential: jest.Mock;
  signOut: jest.Mock;
}

const BASE_CONFIG: FirebaseConfig = {
  apiKey: 'clave-del-emulador',
  authDomain: 'localhost',
  projectId: 'demo-companion',
};
const EMULATOR_CONFIG: FirebaseConfig = {
  ...BASE_CONFIG,
  emulatorUrl: 'http://127.0.0.1:9099',
  emulatorAccount: 'prueba@example.com',
};

let firebaseAuth: FirebaseAuthMock;
let googleCredential: jest.Mock;
let SignInUnavailableError: typeof import('./identity.types').SignInUnavailableError;

/**
 * El módulo guarda su Auth de Firebase en memoria: cada prueba carga una copia
 * nueva, y con ella los simulacros y la clase de error de esa copia.
 */
function loadProvider(): IdentityProvider {
  firebaseAuth = jest.requireMock<FirebaseAuthMock>('firebase/auth');
  googleCredential = firebaseAuth.GoogleAuthProvider.credential;
  ({ SignInUnavailableError } =
    jest.requireActual<typeof import('./identity.types')>('./identity.types'));
  return jest.requireActual<typeof import('./identity')>('./identity').createIdentityProvider();
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
});

describe('inicio de sesión con Google en Android', () => {
  it('con el emulador entra con la cuenta de prueba y entrega el token de Firebase', async () => {
    mockGetFirebaseConfig.mockReturnValue(EMULATOR_CONFIG);

    await expect(loadProvider().signIn()).resolves.toBe('token-de-firebase');

    expect(firebaseAuth.initializeAuth).toHaveBeenCalledWith(expect.anything(), {
      persistence: { type: 'NONE' },
    });
    expect(firebaseAuth.connectAuthEmulator).toHaveBeenCalledWith(
      mockAuth,
      'http://127.0.0.1:9099',
      { disableWarnings: true },
    );
    const googleIdToken = JSON.parse(googleCredential.mock.calls[0][0] as string);
    expect(googleIdToken).toEqual(
      expect.objectContaining({ email: 'prueba@example.com', email_verified: true }),
    );
    expect(firebaseAuth.signInWithCredential).toHaveBeenCalledWith(mockAuth, {
      idToken: googleCredential.mock.calls[0][0],
    });
  });

  it('no conserva la sesión de Firebase después de obtener la identidad', async () => {
    mockGetFirebaseConfig.mockReturnValue(EMULATOR_CONFIG);

    await loadProvider().signIn();

    expect(firebaseAuth.signOut).toHaveBeenCalledWith(mockAuth);
    expect(mockUser.getIdToken.mock.invocationCallOrder[0]).toBeLessThan(
      firebaseAuth.signOut.mock.invocationCallOrder[0],
    );
  });

  it('la misma cuenta entrega siempre la misma identidad de Google', async () => {
    mockGetFirebaseConfig.mockReturnValue(EMULATOR_CONFIG);
    const provider = loadProvider();

    await provider.signIn();
    await provider.signIn();

    expect(googleCredential.mock.calls[1][0]).toBe(googleCredential.mock.calls[0][0]);
    expect(firebaseAuth.initializeAuth).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['sin emulador', BASE_CONFIG],
    [
      'con el emulador pero sin cuenta de prueba',
      { ...BASE_CONFIG, emulatorUrl: 'http://127.0.0.1:9099' },
    ],
  ])('%s avisa que aún no está disponible y no toca Firebase', async (_case, config) => {
    mockGetFirebaseConfig.mockReturnValue(config);

    await expect(loadProvider().signIn()).rejects.toBeInstanceOf(SignInUnavailableError);
    expect(firebaseAuth.initializeAuth).not.toHaveBeenCalled();
    expect(firebaseAuth.signInWithCredential).not.toHaveBeenCalled();
  });

  it('un error de configuración llega como promesa rechazada, también al salir', async () => {
    mockGetFirebaseConfig.mockImplementation(() => {
      throw new Error('Falta la variable de entorno EXPO_PUBLIC_FIREBASE_API_KEY.');
    });
    const provider = loadProvider();

    await expect(provider.signOut()).rejects.toThrow('EXPO_PUBLIC_FIREBASE_API_KEY');
    await expect(provider.signIn()).rejects.toThrow('EXPO_PUBLIC_FIREBASE_API_KEY');
  });
});
