import type { FirebaseApp } from 'firebase/app';
import { FirebaseError, getApps, initializeApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import {
  browserPopupRedirectResolver,
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';

import { getFirebaseConfig } from '@/core/config';

import type { IdentityProvider } from './identity.types';
import { SignInCancelledError } from './identity.types';

const CANCELLED_CODES = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);
const ALREADY_INITIALIZED = 'auth/already-initialized';

let cachedAuth: Auth | undefined;

/**
 * Firebase solo da la identidad, una vez: su sesión vive en memoria. Por
 * omisión el SDK la guardaría (con su token de renovación) en IndexedDB o en
 * `localStorage`, y en el navegador no se guarda ningún token.
 */
function createAuth(app: FirebaseApp): Auth {
  try {
    return initializeAuth(app, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch (error) {
    // Al recargar el código en desarrollo la app de Firebase ya tiene su Auth.
    if (error instanceof FirebaseError && error.code === ALREADY_INITIALIZED) {
      return getAuth(app);
    }
    throw error;
  }
}

function firebaseAuth(): Auth {
  if (cachedAuth) {
    return cachedAuth;
  }
  const { apiKey, authDomain, projectId, emulatorUrl } = getFirebaseConfig();
  const app = getApps()[0] ?? initializeApp({ apiKey, authDomain, projectId });
  const auth = createAuth(app);
  if (emulatorUrl) {
    connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
  }
  cachedAuth = auth;
  return auth;
}

/** Inicio de sesión con Google en web y escritorio: ventana emergente de Firebase. */
export function createIdentityProvider(): IdentityProvider {
  return {
    async signIn() {
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const auth = firebaseAuth();
        const credential = await signInWithPopup(auth, provider);
        const idToken = await credential.user.getIdToken();
        // La identidad ya se obtuvo: la sesión de Firebase no se conserva.
        await firebaseSignOut(auth);
        return idToken;
      } catch (error) {
        if (error instanceof FirebaseError && CANCELLED_CODES.has(error.code)) {
          throw new SignInCancelledError();
        }
        throw error;
      }
    },
    async signOut() {
      await firebaseSignOut(firebaseAuth());
    },
  };
}
