import * as SecureStore from 'expo-secure-store';

import type { UnitStorage } from './unitStorage.types';
import { parseUnits, unitsKey } from './unitStorage.types';

/**
 * Android: la copia va en el mismo almacén del dispositivo que la sesión, con
 * su propia llave por entorno. No es un secreto y no se borra al cerrar sesión:
 * las unidades son las mismas para cualquier persona y negocio.
 */
export function createUnitStorage(env: string): UnitStorage {
  const key = unitsKey(env);
  return {
    read: async () => {
      try {
        return parseUnits(await SecureStore.getItemAsync(key));
      } catch {
        return null;
      }
    },
    write: async (units) => {
      try {
        await SecureStore.setItemAsync(key, JSON.stringify(units));
      } catch {
        // Sin la copia la app funciona igual con conexión: se intenta de nuevo en la siguiente descarga.
      }
    },
  };
}
