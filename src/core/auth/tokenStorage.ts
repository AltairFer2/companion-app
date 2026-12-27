import * as SecureStore from 'expo-secure-store';

import { createSecureTokenStorage } from './secureTokenStorage';
import type { TokenStorage } from './tokenStorage.types';

/** Android: la sesión se cifra con el almacén de llaves del sistema. */
export function createTokenStorage(env: string): TokenStorage {
  return createSecureTokenStorage(env, 'android', SecureStore);
}
