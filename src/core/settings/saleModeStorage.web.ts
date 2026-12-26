import type { SaleModeStorage } from './saleModeStorage.types';
import { isSaleMode, saleModeKey } from './saleModeStorage.types';

/**
 * Navegador: la preferencia se recuerda en `localStorage`, como el tema. Es una
 * preferencia de interfaz: ahí nunca van credenciales ni tokens.
 */
export function createSaleModeStorage(env: string): SaleModeStorage {
  const key = saleModeKey(env);
  return {
    read: () => {
      try {
        const stored = window.localStorage.getItem(key);
        return Promise.resolve(isSaleMode(stored) ? stored : null);
      } catch {
        // El navegador puede negar el almacenamiento (modo privado, políticas): vale la de fábrica.
        return Promise.resolve(null);
      }
    },
    write: (mode) => {
      try {
        window.localStorage.setItem(key, mode);
      } catch {
        // Sin almacenamiento la elección vale en esta visita; solo no se recuerda.
      }
      return Promise.resolve();
    },
  };
}
