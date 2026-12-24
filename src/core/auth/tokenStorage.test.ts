import * as SecureStore from 'expo-secure-store';

import type { SessionGrant } from '@/core/api';
import {
  createFakeApi,
  createFakeIdentity,
  createGrant,
  createSummary,
  TEST_API_URL,
} from '@/core/testing';

import { SessionStore } from './sessionStore';
import { createTokenStorage } from './tokenStorage';
import {
  StorageError,
  closedSessionKey,
  deviceKey,
  serializeSession,
  sessionKey,
  storageKey,
} from './tokenStorage.types';

const secureStore = jest.mocked(SecureStore);

/** Lo que hace el SecureStore simulado de `jest.setup.ts`, para envolverlo en las pruebas. */
const realSetItem = secureStore.setItemAsync.getMockImplementation() as (
  key: string,
  value: string,
) => Promise<void>;

const STORAGE_FAILED =
  'El almacén seguro de este equipo no pudo guardar ni leer tu sesión. Inicia sesión de nuevo.';

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Detiene la siguiente escritura en SecureStore hasta llamar a `release`, como
 * un almacén lento: deja ver qué pasa si otra escritura se cruza. Con `fails`,
 * al soltarla falla sin guardar.
 */
function holdNextWrite(fails = false): { started: () => boolean; release: () => void } {
  let release: (() => void) | null = null;
  secureStore.setItemAsync.mockImplementationOnce(
    (key, value) =>
      new Promise<void>((resolve, reject) => {
        release = () =>
          fails
            ? reject(new Error('Keystore no disponible'))
            : void realSetItem(key, value).then(resolve);
      }),
  );
  return {
    started: () => release !== null,
    release: () => release?.(),
  };
}

/** Una sesión de otra cuenta, en otro negocio. */
function otherAccount(sequence: number): SessionGrant {
  const grant = createGrant(['ventas.venta.crear'], sequence);
  grant.summary.session_id = `session-${sequence}`;
  grant.summary.user = { ...grant.summary.user, id: 'user-2', name: 'Beto Ruiz' };
  grant.summary.business = { ...grant.summary.business, id: 'business-2', name: 'Sol' };
  return grant;
}

describe('almacén de la sesión en Android', () => {
  beforeEach(async () => {
    await createTokenStorage('dev').clear();
    jest.clearAllMocks();
  });

  it('guarda el token y el resumen de su sesión juntos, en una sola llave y por entorno', async () => {
    const storage = createTokenStorage('dev');

    await storage.write('refresh-1', createSummary(['catalogo.producto.ver']));

    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(1);
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(sessionKey('dev'), expect.any(String));
    await expect(storage.read()).resolves.toMatchObject({
      refreshToken: 'refresh-1',
      summary: {
        session_id: 'session-1',
        user: { id: 'user-1', email: null },
        business: { id: 'business-1' },
        permissions: ['catalogo.producto.ver'],
      },
    });
    await expect(createTokenStorage('test').read()).resolves.toBeNull();
  });

  it('no guarda el correo de la persona', async () => {
    await createTokenStorage('dev').write('refresh-1', createSummary());

    const saved = await SecureStore.getItemAsync(sessionKey('dev'));
    expect(saved).toContain('Ana López');
    expect(saved).not.toContain('ana@example.com');
  });

  it('ignora una sesión de otro entorno, dañada o cuyo resumen no corresponde', async () => {
    const storage = createTokenStorage('dev');
    const summary = createSummary();

    await SecureStore.setItemAsync(
      sessionKey('dev'),
      serializeSession('test', 'refresh-1', summary),
    );
    await expect(storage.read()).resolves.toBeNull();

    await SecureStore.setItemAsync(sessionKey('dev'), '{no es json');
    await expect(storage.read()).resolves.toBeNull();

    const saved = JSON.parse(serializeSession('dev', 'refresh-1', summary)) as {
      business_id: string;
    };
    saved.business_id = 'business-2';
    await SecureStore.setItemAsync(sessionKey('dev'), JSON.stringify(saved));
    await expect(storage.read()).resolves.toBeNull();
  });

  it('lee el token del formato anterior, sin resumen, y lo reemplaza al guardar', async () => {
    const storage = createTokenStorage('dev');
    await SecureStore.setItemAsync(storageKey('dev'), 'refresh-viejo');

    await expect(storage.read()).resolves.toEqual({ refreshToken: 'refresh-viejo', summary: null });

    await storage.write('refresh-1', createSummary());
    await expect(SecureStore.getItemAsync(storageKey('dev'))).resolves.toBeNull();
    await expect(storage.read()).resolves.toMatchObject({ refreshToken: 'refresh-1' });
  });

  it('al borrar quita la sesión y el token del formato anterior', async () => {
    const storage = createTokenStorage('dev');
    await storage.write('refresh-1', createSummary());
    await SecureStore.setItemAsync(storageKey('dev'), 'refresh-viejo');

    await storage.clear();

    await expect(storage.read()).resolves.toBeNull();
  });

  it('si el borrado falla, la sesión queda cerrada hasta que se guarde otra', async () => {
    const storage = createTokenStorage('dev');
    await storage.write('refresh-1', createSummary());
    secureStore.deleteItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));

    await expect(storage.clear()).rejects.toBeInstanceOf(StorageError);
    await expect(SecureStore.getItemAsync(closedSessionKey('dev'))).resolves.toBe('1');
    await expect(storage.read()).resolves.toBeNull();

    await storage.write('refresh-2', createSummary());
    await expect(SecureStore.getItemAsync(closedSessionKey('dev'))).resolves.toBeNull();
    await expect(storage.read()).resolves.toMatchObject({ refreshToken: 'refresh-2' });
  });

  it('guarda la credencial del dispositivo cifrada, una por negocio y por entorno', async () => {
    const storage = createTokenStorage('dev');

    await storage.writeDevice('business-1', { deviceId: 'device-1', credential: 'secreta-1' });
    await storage.writeDevice('business-2', { deviceId: 'device-2', credential: 'secreta-2' });

    await expect(storage.readDevice('business-1')).resolves.toEqual({
      deviceId: 'device-1',
      credential: 'secreta-1',
    });
    await expect(storage.readDevice('business-2')).resolves.toEqual({
      deviceId: 'device-2',
      credential: 'secreta-2',
    });
    await expect(storage.readDevice('business-3')).resolves.toBeNull();
    await expect(createTokenStorage('test').readDevice('business-1')).resolves.toBeNull();
    expect(await SecureStore.getItemAsync(deviceKey('dev', 'business-1'))).toContain('secreta-1');
  });

  it('cerrar la sesión no borra la credencial del dispositivo: el equipo sigue enrolado', async () => {
    const storage = createTokenStorage('dev');
    await storage.write('refresh-1', createSummary());
    await storage.writeDevice('business-1', { deviceId: 'device-1', credential: 'secreta-1' });

    await storage.clear();

    await expect(storage.read()).resolves.toBeNull();
    await expect(storage.readDevice('business-1')).resolves.toEqual({
      deviceId: 'device-1',
      credential: 'secreta-1',
    });
  });

  it('ignora un dispositivo guardado que está dañado o incompleto', async () => {
    const storage = createTokenStorage('dev');
    const key = deviceKey('dev', 'business-1');

    for (const damaged of ['no es json', '{"device_id":"device-1"}', '{"credential":"x"}', '""']) {
      await SecureStore.setItemAsync(key, damaged);
      await expect(storage.readDevice('business-1')).resolves.toBeNull();
    }
  });

  it('un fallo de SecureStore con el dispositivo llega como error del almacén', async () => {
    const storage = createTokenStorage('dev');
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));

    await expect(storage.readDevice('business-1')).rejects.toBeInstanceOf(StorageError);
  });

  it('un fallo de SecureStore llega como error del almacén, no de la red, y no traba lo que sigue', async () => {
    const storage = createTokenStorage('dev');
    secureStore.setItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));

    await expect(storage.write('refresh-1', createSummary())).rejects.toBeInstanceOf(StorageError);
    await expect(storage.read()).rejects.toBeInstanceOf(StorageError);
    await expect(storage.read()).resolves.toBeNull();
    await storage.write('refresh-2', createSummary());
    await expect(storage.read()).resolves.toMatchObject({ refreshToken: 'refresh-2' });
  });

  it('dos escrituras que se cruzan no mezclan el token de una cuenta con el resumen de otra', async () => {
    const storage = createTokenStorage('dev');
    const first = holdNextWrite();
    const beto = otherAccount(5);

    const writingAna = storage.write('refresh-ana', createSummary());
    const writingBeto = storage.write(beto.refresh_token, beto.summary);
    await settle();
    // La segunda espera a la primera: nunca corren a la vez.
    expect(first.started()).toBe(true);
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(1);
    first.release();
    await Promise.all([writingAna, writingBeto]);

    await expect(storage.read()).resolves.toMatchObject({
      refreshToken: 'refresh-5',
      summary: { user: { id: 'user-2' }, business: { id: 'business-2' } },
    });
  });

  it('si falla el borrado al cerrar sesión, un arranque en frío sin red no abre la sesión anterior', async () => {
    const storage = createTokenStorage('dev');
    const api = createFakeApi({
      'POST /auth/refresh/': () => ({ body: createGrant(['catalogo.producto.ver'], 2) }),
      'POST /auth/logout/': () => ({ status: 204 }),
    });
    await storage.write('refresh-1', createSummary());
    const store = new SessionStore({
      baseUrl: TEST_API_URL,
      identity: createFakeIdentity(),
      storage,
      fetch: api.fetch,
    });
    await store.restore();

    secureStore.deleteItemAsync.mockRejectedValueOnce(new Error('Keystore no disponible'));
    await store.signOut();
    expect(store.getState()).toEqual({ status: 'signedOut', notice: STORAGE_FAILED });

    const coldStart = new SessionStore({
      baseUrl: TEST_API_URL,
      identity: createFakeIdentity(),
      storage: createTokenStorage('dev'),
      fetch: () => Promise.reject(new TypeError('Network request failed')),
    });
    await coldStart.restore();

    expect(coldStart.getState()).toMatchObject({ status: 'signedOut' });
    expect(coldStart.getAccessToken()).toBeNull();
    await expect(SecureStore.getItemAsync(sessionKey('dev'))).resolves.toBeNull();
  });

  /** Sesión abierta con el almacén de Android, lista para que otra se cruce con su renovación. */
  async function signedInStore(switchTo: SessionGrant) {
    const storage = createTokenStorage('dev');
    const api = createFakeApi({
      'POST /auth/refresh/': () => ({ body: createGrant(['catalogo.producto.ver'], 2) }),
      'POST /auth/switch/': () => ({ body: switchTo }),
    });
    await storage.write('refresh-1', createSummary());
    const store = new SessionStore({
      baseUrl: TEST_API_URL,
      identity: createFakeIdentity(),
      storage,
      fetch: api.fetch,
    });
    await store.restore();
    return { storage, store };
  }

  /** La renovación se guarda despacio y el cambio de negocio se cruza con ella. */
  async function renewWhileSwitching(store: SessionStore, renewalWriteFails: boolean) {
    const slow = holdNextWrite(renewalWriteFails);
    const renewing = store.refresh();
    while (!slow.started()) {
      await settle();
    }
    const switching = store.switchBusiness('business-2');
    await settle();
    slow.release();
    await Promise.all([renewing, switching]);
  }

  it('si dos sesiones se abren a la vez, queda guardada la misma que queda abierta', async () => {
    const { storage, store } = await signedInStore(otherAccount(5));

    await renewWhileSwitching(store, false);

    expect(store.getState()).toMatchObject({
      status: 'signedIn',
      summary: { business: { id: 'business-2' } },
    });
    expect(store.getAccessToken()).toBe('access-5');
    await expect(storage.read()).resolves.toMatchObject({
      refreshToken: 'refresh-5',
      summary: { user: { id: 'user-2' }, business: { id: 'business-2' } },
    });
  });

  it('si falla el guardado de una sesión que otra ya reemplazó, no cierra la más reciente', async () => {
    const { storage, store } = await signedInStore(otherAccount(5));

    await renewWhileSwitching(store, true);

    expect(store.getState()).toMatchObject({
      status: 'signedIn',
      summary: { business: { id: 'business-2' } },
    });
    expect(store.getAccessToken()).toBe('access-5');
    await expect(storage.read()).resolves.toMatchObject({ refreshToken: 'refresh-5' });
  });
});
