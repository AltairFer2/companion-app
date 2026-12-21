import type { UnitStorage } from './unitStorage.types';

/**
 * Navegador: no se guarda copia. La web no abre sin conexión al recargar y lo
 * único que recuerda es la preferencia de tema.
 */
export function createUnitStorage(): UnitStorage {
  return {
    read: () => Promise.resolve(null),
    write: () => Promise.resolve(),
  };
}
