import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { FirebaseError, getApps, initializeApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithCredential,
  signOut as firebaseSignOut,
} from 'firebase/auth';

import type { FirebaseConfig } from '@/core/config';
import { ConfigError, getFirebaseConfig } from '@/core/config';
import { t } from '@/core/i18n';

import type { IdentityProvider } from './identity.types';
import { SignInCancelledError, SignInUnavailableError } from './identity.types';

const ALREADY_INITIALIZED = 'auth/already-initialized';
/** Códigos del selector de Google que no son un error que mostrar. */
const PICKER_CANCELLED_CODES = new Set([statusCodes.SIGN_IN_CANCELLED, statusCodes.IN_PROGRESS]);

/** Configuración con la que Android entra al emulador: su URL y la cuenta de prueba. */
type EmulatorConfig = FirebaseConfig & { emulatorUrl: string; emulatorAccount: string };

let cachedAuth: Auth | undefined;

function isEmulatorConfig(config: FirebaseConfig): config is EmulatorConfig {
  return Boolean(config.emulatorUrl && config.emulatorAccount);
}

/**
 * Firebase solo da la identidad, una vez: su sesión vive en memoria y no se
 * guarda en el teléfono. La sesión de Mitsu la guarda el almacén seguro.
 */
function firebaseAuth({ apiKey, authDomain, projectId, emulatorUrl }: FirebaseConfig): Auth {
  if (cachedAuth) {
    return cachedAuth;
  }
  const app = getApps()[0] ?? initializeApp({ apiKey, authDomain, projectId });
  let auth: Auth;
  try {
    auth = initializeAuth(app, { persistence: inMemoryPersistence });
  } catch (error) {
    // Al recargar el código en desarrollo la app de Firebase ya tiene su Auth.
    if (!(error instanceof FirebaseError && error.code === ALREADY_INITIALIZED)) {
      throw error;
    }
    auth = getAuth(app);
  }
  if (emulatorUrl) {
    connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
  }
  cachedAuth = auth;
  return auth;
}

/**
 * Cambia el token de Google por el de identidad de Firebase, el que recibe
 * `/auth/exchange/`. Es el mismo paso con el emulador y con el selector nativo.
 */
async function firebaseIdToken(config: FirebaseConfig, googleIdToken: string): Promise<string> {
  const auth = firebaseAuth(config);
  const { user } = await signInWithCredential(auth, GoogleAuthProvider.credential(googleIdToken));
  const idToken = await user.getIdToken();
  // La identidad ya se obtuvo: la sesión de Firebase no se conserva.
  await firebaseSignOut(auth);
  return idToken;
}

/**
 * Token de Google que acepta el emulador: los datos de la cuenta en JSON, sin
 * firma. El emulador vincula la cuenta por su correo verificado, así que es la
 * misma persona que entra desde la ventana del emulador en web.
 */
function emulatorGoogleIdToken(email: string): string {
  return JSON.stringify({ sub: `emulador-${email}`, email, email_verified: true });
}

function isPickerCancelled(error: unknown): boolean {
  return isErrorWithCode(error) && PICKER_CANCELLED_CODES.has(error.code);
}

/**
 * Abre el selector de cuentas de Google del sistema y devuelve el token de
 * Google de la cuenta elegida. Google solo entrega la app firmada con una
 * llave cuya huella SHA-1 está registrada en Firebase (subfase 3.6).
 */
async function pickGoogleAccount(webClientId: string): Promise<string> {
  try {
    // El cliente web hace que Google incluya el token de identidad, con ese
    // cliente como audiencia, que Firebase reconoce como de su proyecto.
    GoogleSignin.configure({ webClientId });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response)) {
      throw new SignInCancelledError();
    }
    // Google no recuerda la cuenta: la próxima vez vuelve a preguntar cuál.
    await GoogleSignin.signOut();
    if (!response.data.idToken) {
      throw new SignInUnavailableError(t('auth.googleTokenMissing'));
    }
    return response.data.idToken;
  } catch (error) {
    if (isPickerCancelled(error)) {
      throw new SignInCancelledError();
    }
    if (isErrorWithCode(error) && error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      throw new SignInUnavailableError(t('auth.playServicesUnavailable'));
    }
    throw error;
  }
}

function requireWebClientId(config: FirebaseConfig): string {
  if (!config.googleWebClientId) {
    throw new ConfigError(
      t('config.missingVariable', { name: 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID' }),
    );
  }
  return config.googleWebClientId;
}

async function signIn(config: FirebaseConfig): Promise<string> {
  if (isEmulatorConfig(config)) {
    return firebaseIdToken(config, emulatorGoogleIdToken(config.emulatorAccount));
  }
  if (config.emulatorUrl) {
    throw new SignInUnavailableError(t('auth.emulatorAccountMissing'));
  }
  const googleIdToken = await pickGoogleAccount(requireWebClientId(config));
  return firebaseIdToken(config, googleIdToken);
}

/**
 * Inicio de sesión con Google en Android (ADR 0002 de companion-api).
 *
 * Con cuentas reales abre el selector de cuentas de Google del sistema. En
 * `dev` con el emulador de Firebase Auth entra, sin selector, con la cuenta de
 * prueba de `EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT`. Los dos terminan igual:
 * `signInWithCredential` y el token de Firebase para la sesión. La
 * configuración se lee al iniciar sesión, no al abrir la app. La versión de
 * web y escritorio vive en `identity.web.ts`.
 */
export function createIdentityProvider(): IdentityProvider {
  // `async`: un error de configuración llega como promesa rechazada, que la
  // sesión ya sabe atender, y no como una excepción al llamar.
  return {
    signIn: async () => signIn(getFirebaseConfig()),
    signOut: async () => {
      await firebaseSignOut(firebaseAuth(getFirebaseConfig()));
    },
  };
}
