import type { FirebaseConfig } from '@/core/config';

import type { IdentityProvider } from './identity.types';

const mockAuth = { name: 'auth-del-emulador' };
const mockUser = { getIdToken: jest.fn(() => Promise.resolve('token-de-firebase')) };
const mockGetFirebaseConfig = jest.fn<FirebaseConfig, []>();

jest.mock('@/core/config', () => ({
  ConfigError: class ConfigError extends Error {},
  getFirebaseConfig: () => mockGetFirebaseConfig(),
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(() => Promise.resolve(true)),
    signIn: jest.fn(() =>
      Promise.resolve({ type: 'success', data: { idToken: 'token-de-google' } }),
    ),
    signOut: jest.fn(() => Promise.resolve(null)),
  },
  isCancelledResponse: (response: { type: string }) => response.type === 'cancelled',
  isErrorWithCode: (error: unknown) => error instanceof Error && 'code' in error,
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  },
}));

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

interface GoogleSigninMock {
  GoogleSignin: {
    configure: jest.Mock;
    hasPlayServices: jest.Mock;
    signIn: jest.Mock;
    signOut: jest.Mock;
  };
}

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
const REAL_CONFIG: FirebaseConfig = {
  apiKey: 'clave-publica',
  authDomain: 'proyecto.firebaseapp.com',
  projectId: 'proyecto',
  googleWebClientId: '123-web.apps.googleusercontent.com',
};
const EMULATOR_CONFIG: FirebaseConfig = {
  ...BASE_CONFIG,
  emulatorUrl: 'http://127.0.0.1:9099',
  emulatorAccount: 'prueba@example.com',
};

let firebaseAuth: FirebaseAuthMock;
let googleCredential: jest.Mock;
let picker: GoogleSigninMock['GoogleSignin'];
let SignInCancelledError: typeof import('./identity.types').SignInCancelledError;
let SignInUnavailableError: typeof import('./identity.types').SignInUnavailableError;
let ConfigError: new (message: string) => Error;

/**
 * El módulo guarda su Auth de Firebase en memoria: cada prueba carga una copia
 * nueva, y con ella los simulacros y la clase de error de esa copia.
 */
function loadProvider(): IdentityProvider {
  firebaseAuth = jest.requireMock<FirebaseAuthMock>('firebase/auth');
  googleCredential = firebaseAuth.GoogleAuthProvider.credential;
  picker = jest.requireMock<GoogleSigninMock>(
    '@react-native-google-signin/google-signin',
  ).GoogleSignin;
  ({ ConfigError } = jest.requireMock<{ ConfigError: typeof ConfigError }>('@/core/config'));
  ({ SignInCancelledError, SignInUnavailableError } =
    jest.requireActual<typeof import('./identity.types')>('./identity.types'));
  return jest.requireActual<typeof import('./identity')>('./identity').createIdentityProvider();
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
});

function pickerError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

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

  it('con el emulador pero sin cuenta de prueba avisa qué falta y no abre el selector', async () => {
    mockGetFirebaseConfig.mockReturnValue({ ...BASE_CONFIG, emulatorUrl: 'http://127.0.0.1:9099' });

    await expect(loadProvider().signIn()).rejects.toBeInstanceOf(SignInUnavailableError);
    expect(picker.signIn).not.toHaveBeenCalled();
    expect(firebaseAuth.signInWithCredential).not.toHaveBeenCalled();
  });

  it('el emulador no abre el selector de cuentas de Google', async () => {
    mockGetFirebaseConfig.mockReturnValue(EMULATOR_CONFIG);

    await loadProvider().signIn();

    expect(picker.signIn).not.toHaveBeenCalled();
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

describe('selector de cuentas de Google en Android', () => {
  it('cambia el token de la cuenta elegida por el de Firebase, sin el emulador', async () => {
    mockGetFirebaseConfig.mockReturnValue(REAL_CONFIG);

    await expect(loadProvider().signIn()).resolves.toBe('token-de-firebase');

    expect(picker.configure).toHaveBeenCalledWith({
      webClientId: '123-web.apps.googleusercontent.com',
    });
    expect(picker.hasPlayServices).toHaveBeenCalledWith({ showPlayServicesUpdateDialog: true });
    expect(googleCredential).toHaveBeenCalledWith('token-de-google');
    expect(firebaseAuth.signInWithCredential).toHaveBeenCalledWith(mockAuth, {
      idToken: 'token-de-google',
    });
    expect(firebaseAuth.connectAuthEmulator).not.toHaveBeenCalled();
  });

  it('no conserva la sesión de Google ni la de Firebase', async () => {
    mockGetFirebaseConfig.mockReturnValue(REAL_CONFIG);

    await loadProvider().signIn();

    expect(picker.signOut).toHaveBeenCalledTimes(1);
    expect(firebaseAuth.signOut).toHaveBeenCalledWith(mockAuth);
  });

  it.each([
    ['cierra el selector', () => Promise.resolve({ type: 'cancelled', data: null })],
    ['Android avisa la cancelación', () => Promise.reject(pickerError('SIGN_IN_CANCELLED'))],
    ['ya hay un selector abierto', () => Promise.reject(pickerError('IN_PROGRESS'))],
  ])('si la persona %s no es un error que mostrar', async (_case, outcome) => {
    mockGetFirebaseConfig.mockReturnValue(REAL_CONFIG);
    const provider = loadProvider();
    picker.signIn.mockImplementationOnce(outcome);

    await expect(provider.signIn()).rejects.toBeInstanceOf(SignInCancelledError);
    expect(firebaseAuth.signInWithCredential).not.toHaveBeenCalled();
  });

  it('sin servicios de Google Play explica qué falta', async () => {
    mockGetFirebaseConfig.mockReturnValue(REAL_CONFIG);
    const provider = loadProvider();
    picker.hasPlayServices.mockRejectedValueOnce(pickerError('PLAY_SERVICES_NOT_AVAILABLE'));

    await expect(provider.signIn()).rejects.toBeInstanceOf(SignInUnavailableError);
    expect(picker.signIn).not.toHaveBeenCalled();
  });

  it('si Google no entrega el token de identidad no sigue con Firebase', async () => {
    mockGetFirebaseConfig.mockReturnValue(REAL_CONFIG);
    const provider = loadProvider();
    picker.signIn.mockResolvedValueOnce({ type: 'success', data: { idToken: null } });

    await expect(provider.signIn()).rejects.toBeInstanceOf(SignInUnavailableError);
    expect(firebaseAuth.signInWithCredential).not.toHaveBeenCalled();
  });

  it('sin el cliente web falla nombrando la variable y no abre el selector', async () => {
    mockGetFirebaseConfig.mockReturnValue(BASE_CONFIG);
    const provider = loadProvider();

    const signIn = provider.signIn();

    await expect(signIn).rejects.toBeInstanceOf(ConfigError);
    await expect(signIn).rejects.toThrow('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID');
    expect(picker.signIn).not.toHaveBeenCalled();
  });

  it('cualquier otro error del selector llega tal cual', async () => {
    mockGetFirebaseConfig.mockReturnValue(REAL_CONFIG);
    const provider = loadProvider();
    picker.signIn.mockRejectedValueOnce(pickerError('DEVELOPER_ERROR'));

    await expect(provider.signIn()).rejects.toThrow('DEVELOPER_ERROR');
  });
});
