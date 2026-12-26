import * as SecureStore from 'expo-secure-store';

import type { SaleModeStorage } from './saleModeStorage.types';
import { isSaleMode, saleModeKey } from './saleModeStorage.types';

/**
 * Android: la preferencia va en el mismo almacén del dispositivo que la copia
 * de las unidades, con su propia llave por entorno. No es un secreto y no se
 * borra al cerrar sesión: es de este equipo, lo use quien lo use.
 */
export function createSaleModeStorage(env: string): SaleModeStorage {
  const key = saleModeKey(env);
  return {
    read: async () => {
      try {
        const stored = await SecureStore.getItemAsync(key);
        return isSaleMode(stored) ? stored : null;
      } catch {
        return null;
      }
    },
    write: async (mode) => {
      try {
        await SecureStore.setItemAsync(key, mode);
      } catch {
        // Sin almacén la elección vale mientras la app siga abierta; solo no se recuerda.
      }
    },
  };
}
