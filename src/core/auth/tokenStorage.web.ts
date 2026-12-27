import { getDesktop } from '@/core/desktop';

import { createSecureTokenStorage } from './secureTokenStorage';
import type { TokenStorage } from './tokenStorage.types';
import { signOutPendingKey } from './tokenStorage.types';

const PENDING = '1';

/**
 * Navegador: aquí no se guarda ningún token. El de renovación viaja en una
 * cookie `HttpOnly` que pone la API y que este código no puede leer, así que
 * un script ajeno en la página tampoco. El de acceso vive solo en memoria.
 *
 * Lo único que se guarda es una marca, sin ningún dato de la sesión, para
 * terminar de cerrar una sesión que no se pudo cerrar por falta de red.
 *
 * La credencial del dispositivo enrolado tampoco se guarda aquí: también va en
 * una cookie `HttpOnly`, y con ella la API liga la sesión por su cuenta.
 *
 * El escritorio no usa cookies: guarda la sesión como Android, cifrada con DPAPI.
 */
export function createTokenStorage(env: string): TokenStorage {
  const desktop = getDesktop();
  if (desktop) {
    return createSecureTokenStorage(env, 'windows', desktop.secrets);
  }
  const key = signOutPendingKey(env);
  return {
    transport: 'cookie',
    platform: 'web',
    read: () => Promise.resolve(null),
    // Ni el token ni el resumen: la web no abre sin conexión al recargar.
    write: () => Promise.resolve(),
    clear: () => Promise.resolve(),
    isSignOutPending: () => Promise.resolve(globalThis.localStorage.getItem(key) === PENDING),
    setSignOutPending: (pending) => {
      if (pending) {
        globalThis.localStorage.setItem(key, PENDING);
      } else {
        globalThis.localStorage.removeItem(key);
      }
      return Promise.resolve();
    },
    readDevice: () => Promise.resolve(null),
    writeDevice: () => Promise.resolve(),
  };
}
