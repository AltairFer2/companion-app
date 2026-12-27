import { FirebaseError, getApps, initializeApp } from 'firebase/app';
import type { Auth, PopupRedirectResolver } from 'firebase/auth';
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithCredential,
  signOut,
} from 'firebase/auth';

import type { FirebaseConfig } from '@/core/config';

/** El paso por Firebase que comparten Android, el navegador y el escritorio. */

const ALREADY_INITIALIZED = 'auth/already-initialized';

let cachedAuth: Auth | undefined;

/**
 * Firebase solo da la identidad, una vez: su sesión vive en memoria. Por omisión el
 * SDK la guardaría, con su token de renovación. Solo el navegador pasa
 * `popupRedirectResolver`, el de la ventana emergente: carga código remoto de Google.
 */
export function firebaseAuth(
  { apiKey, authDomain, projectId, emulatorUrl }: FirebaseConfig,
  popupRedirectResolver?: PopupRedirectResolver,
): Auth {
  if (cachedAuth) {
    return cachedAuth;
  }
  const app = getApps()[0] ?? initializeApp({ apiKey, authDomain, projectId });
  let auth: Auth;
  try {
    auth = initializeAuth(app, {
      persistence: inMemoryPersistence,
      popupRedirectResolver,
    });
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
 * `/auth/exchange/`. Es el mismo paso con el emulador y con cuentas reales.
 */
export async function firebaseIdToken(
  config: FirebaseConfig,
  googleIdToken: string,
): Promise<string> {
  const auth = firebaseAuth(config);
  const { user } = await signInWithCredential(auth, GoogleAuthProvider.credential(googleIdToken));
  const idToken = await user.getIdToken();
  // La identidad ya se obtuvo: la sesión de Firebase no se conserva.
  await signOut(auth);
  return idToken;
}

/**
 * Token de Google que acepta el emulador: los datos de la cuenta en JSON, sin
 * firma. El emulador vincula la cuenta por su correo verificado, así que es la
 * misma persona que entra desde la ventana del emulador en web.
 */
export function emulatorGoogleIdToken(email: string): string {
  return JSON.stringify({ sub: `emulador-${email}`, email, email_verified: true });
}
