import type { Schemas } from '@/core/api';
import type { SecretStore } from '@/core/desktop';

import type { SavedSession, TokenStorage } from './tokenStorage.types';
import {
  StorageError,
  closedSessionKey,
  deviceKey,
  parseDevice,
  parseSession,
  serializeDevice,
  serializeSession,
  sessionKey,
  storageKey,
} from './tokenStorage.types';

/** Valor de la marca de sesión cerrada. */
const CLOSED = '1';

/** Convierte cualquier fallo del almacén seguro en `StorageError`, para no confundirlo con la red. */
async function guarded<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new StorageError(error);
  }
}

/**
 * Android y escritorio: la sesión (token de renovación y resumen) se guarda en el
 * almacén seguro del equipo, en una sola llave y con una sola escritura:
 * nunca queda el token de una cuenta con el resumen de otra. Salir lo borra
 * todo de inmediato, con o sin red; si el borrado falla, una marca deja esa
 * sesión cerrada hasta que se pueda borrar.
 *
 * La credencial del dispositivo enrolado va aparte, cifrada igual y una por
 * negocio. Salir no la borra: el equipo sigue siendo ese dispositivo.
 */
export function createSecureTokenStorage(
  env: string,
  platform: Schemas['PlatformEnum'],
  store: SecretStore,
): TokenStorage {
  const key = sessionKey(env);
  const legacyKey = storageKey(env);
  const closedKey = closedSessionKey(env);
  // Lecturas, escrituras y borrados corren uno tras otro, en el orden en que se
  // pidieron: la última sesión pedida es la que queda guardada.
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = queue.then(() => guarded(operation));
    queue = next.catch(() => undefined);
    return next;
  };

  const erase = async (): Promise<void> => {
    await store.deleteItemAsync(key);
    await store.deleteItemAsync(legacyKey);
    // La marca se quita al final: solo cuando ya no queda nada de la sesión cerrada.
    await store.deleteItemAsync(closedKey);
  };

  const read = async (): Promise<SavedSession | null> => {
    if (await store.getItemAsync(closedKey)) {
      // Una sesión cerrada cuyo borrado falló: nunca se vuelve a usar. Se intenta
      // borrar otra vez; si tampoco se puede, la marca sigue protegiéndola.
      await erase().catch(() => undefined);
      return null;
    }
    const saved = parseSession(env, await store.getItemAsync(key));
    if (saved) {
      return saved;
    }
    // Instalación anterior a la 5.6: solo el token. Sirve para renovar con la
    // API, no para abrir sin conexión.
    const legacyToken = await store.getItemAsync(legacyKey);
    return legacyToken ? { refreshToken: legacyToken, summary: null } : null;
  };

  return {
    transport: 'body',
    platform,
    read: () => inOrder(read),
    write: (refreshToken, summary) =>
      inOrder(async () => {
        await store.setItemAsync(key, serializeSession(env, refreshToken, summary));
        // Ya guardada en el formato nuevo, el token suelto del formato anterior
        // sobra, y la sesión nueva reemplazó a cualquier sesión cerrada.
        await store.deleteItemAsync(legacyKey);
        await store.deleteItemAsync(closedKey);
      }),
    clear: () =>
      inOrder(async () => {
        // Primero se marca la sesión como cerrada: si el borrado falla a la mitad,
        // la marca impide volver a abrirla, con o sin red.
        await store.setItemAsync(closedKey, CLOSED).catch(() => undefined);
        await erase();
      }),
    isSignOutPending: () => Promise.resolve(false),
    setSignOutPending: () => Promise.resolve(),
    readDevice: (businessId) =>
      inOrder(async () => parseDevice(await store.getItemAsync(deviceKey(env, businessId)))),
    writeDevice: (businessId, device) =>
      inOrder(() => store.setItemAsync(deviceKey(env, businessId), serializeDevice(device))),
  };
}
