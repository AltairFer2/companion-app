import { FirebaseError } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';

import { getFirebaseConfig } from '@/core/config';
import { getDesktop } from '@/core/desktop';

import { createDesktopIdentity } from './desktopIdentity';
import { firebaseAuth } from './firebaseIdentity';
import type { IdentityProvider } from './identity.types';
import { SignInCancelledError } from './identity.types';

const CANCELLED_CODES = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

const browserAuth = (): Auth => firebaseAuth(getFirebaseConfig(), browserPopupRedirectResolver);

/**
 * Inicio de sesión con Google: la ventana emergente de Firebase en el navegador, y el
 * navegador del sistema en el escritorio.
 */
export function createIdentityProvider(): IdentityProvider {
  const desktop = getDesktop();
  if (desktop) {
    return createDesktopIdentity(desktop);
  }
  return {
    async signIn() {
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const auth = browserAuth();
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
      await firebaseSignOut(browserAuth());
    },
  };
}
