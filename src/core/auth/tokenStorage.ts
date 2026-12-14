import * as SecureStore from 'expo-secure-store';

import type { TokenStorage } from './tokenStorage.types';
import { storageKey } from './tokenStorage.types';

/**
 * Android: el token de renovación se guarda cifrado con el almacén de llaves
 * del sistema. Salir lo borra de inmediato, con o sin red.
 */
export function createTokenStorage(env: string): TokenStorage {
  const key = storageKey(env);
  return {
    transport: 'body',
    read: () => SecureStore.getItemAsync(key),
    write: (refreshToken) => SecureStore.setItemAsync(key, refreshToken),
    clear: () => SecureStore.deleteItemAsync(key),
    isSignOutPending: () => Promise.resolve(false),
    setSignOutPending: () => Promise.resolve(),
  };
}
