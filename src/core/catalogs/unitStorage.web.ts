import type { UnitStorage } from './unitStorage.types';

/**
 * Navegador: no se guarda copia. La web no abre sin conexión al recargar y lo
 * único que recuerda son preferencias de interfaz: el tema y la forma de vender.
 */
export function createUnitStorage(): UnitStorage {
  return {
    read: () => Promise.resolve(null),
    write: () => Promise.resolve(),
  };
}
