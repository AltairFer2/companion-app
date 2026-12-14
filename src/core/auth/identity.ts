import { t } from '@/core/i18n';

import type { IdentityProvider } from './identity.types';
import { SignInUnavailableError } from './identity.types';

/**
 * Inicio de sesión con Google en Android.
 *
 * Todavía no está disponible: necesita una build de desarrollo y que la huella
 * SHA-1 de la app esté registrada en Firebase (subfases 3.3 y 3.6 del tablero).
 * Mientras tanto avisa con un mensaje claro en lugar de fallar en silencio.
 * La versión de web y escritorio vive en `identity.web.ts`.
 */
export function createIdentityProvider(): IdentityProvider {
  return {
    signIn() {
      return Promise.reject(new SignInUnavailableError(t('auth.androidUnavailable')));
    },
    signOut() {
      return Promise.resolve();
    },
  };
}
