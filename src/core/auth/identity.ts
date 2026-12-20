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
import { getFirebaseConfig } from '@/core/config';
import { t } from '@/core/i18n';

import type { IdentityProvider } from './identity.types';
import { SignInUnavailableError } from './identity.types';

const ALREADY_INITIALIZED = 'auth/already-initialized';

/** Configuración con la que Android puede entrar: el emulador y su cuenta de prueba. */
type EmulatorConfig = FirebaseConfig & { emulatorUrl: string; emulatorAccount: string };

let cachedAuth: Auth | undefined;

function isEmulatorConfig(config: FirebaseConfig): config is EmulatorConfig {
  return Boolean(config.emulatorUrl && config.emulatorAccount);
}

/**
 * Firebase solo da la identidad, una vez: su sesión vive en memoria y no se
 * guarda en el teléfono. La sesión de Mitsu la guarda el almacén seguro.
 */
function emulatorAuth({ apiKey, authDomain, projectId, emulatorUrl }: EmulatorConfig): Auth {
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
  connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
  cachedAuth = auth;
  return auth;
}

/**
 * Token de Google que acepta el emulador: los datos de la cuenta en JSON, sin
 * firma. El emulador vincula la cuenta por su correo verificado, así que es la
 * misma persona que entra desde la ventana del emulador en web.
 */
function emulatorGoogleIdToken(email: string): string {
  return JSON.stringify({ sub: `emulador-${email}`, email, email_verified: true });
}

function emulatorProvider(config: EmulatorConfig): IdentityProvider {
  return {
    async signIn() {
      const auth = emulatorAuth(config);
      const googleCredential = GoogleAuthProvider.credential(
        emulatorGoogleIdToken(config.emulatorAccount),
      );
      const { user } = await signInWithCredential(auth, googleCredential);
      const idToken = await user.getIdToken();
      // La identidad ya se obtuvo: la sesión de Firebase no se conserva.
      await firebaseSignOut(auth);
      return idToken;
    },
    async signOut() {
      await firebaseSignOut(emulatorAuth(config));
    },
  };
}

const unavailableProvider: IdentityProvider = {
  signIn() {
    return Promise.reject(new SignInUnavailableError(t('auth.androidUnavailable')));
  },
  signOut() {
    return Promise.resolve();
  },
};

/**
 * Inicio de sesión con Google en Android (ADR 0002 de companion-api).
 *
 * En `dev` con el emulador de Firebase Auth entra con la cuenta de prueba de
 * `EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT`, por `signInWithCredential`: el mismo
 * paso que seguirá al selector de cuentas de Google. Ese selector nativo
 * todavía falta: necesita registrar la app y la huella SHA-1 de su firma en
 * Firebase (subfase 3.6). Sin emulador avisa con un mensaje claro en lugar de
 * fallar en silencio. La configuración se lee al iniciar sesión, no al abrir.
 * La versión de web y escritorio vive en `identity.web.ts`.
 */
export function createIdentityProvider(): IdentityProvider {
  const provider = (): IdentityProvider => {
    const config = getFirebaseConfig();
    return isEmulatorConfig(config) ? emulatorProvider(config) : unavailableProvider;
  };
  // `async`: un error de configuración llega como promesa rechazada, que la
  // sesión ya sabe atender, y no como una excepción al llamar.
  return {
    signIn: async () => provider().signIn(),
    signOut: async () => provider().signOut(),
  };
}
