import type { DesktopBridge } from '@/core/desktop';
import { createSummary } from '@/core/testing';
import { createFakeDesktop } from '@/core/testing/desktop';

import { StorageError } from './tokenStorage.types';
import { createTokenStorage } from './tokenStorage.web';

const mockGetDesktop = jest.fn<DesktopBridge | null, []>(() => null);
jest.mock('@/core/desktop', () => ({ getDesktop: () => mockGetDesktop() }));

/** `localStorage` mínimo: en las pruebas no hay navegador. */
function installLocalStorage(): Map<string, string> {
  const items = new Map<string, string>();
  const fake = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
    removeItem: (key: string) => {
      items.delete(key);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true });
  return items;
}

describe('almacén de la sesión en el navegador', () => {
  it('nunca guarda el token de renovación ni el resumen de la sesión', async () => {
    const items = installLocalStorage();
    const storage = createTokenStorage('dev');

    await storage.write('refresh-secreto', createSummary(['catalogo.producto.ver']));

    expect(storage.transport).toBe('cookie');
    await expect(storage.read()).resolves.toBeNull();
    expect([...items.values()].join('')).not.toContain('refresh-secreto');
    expect(items.size).toBe(0);
  });

  it('nunca guarda la credencial del dispositivo: va en una cookie que la app no ve', async () => {
    const items = installLocalStorage();
    const storage = createTokenStorage('dev');

    await storage.writeDevice('business-1', { deviceId: 'device-1', credential: 'secreta-1' });

    await expect(storage.readDevice('business-1')).resolves.toBeNull();
    expect(items.size).toBe(0);
  });

  it('solo guarda la marca de un cierre de sesión pendiente, por entorno', async () => {
    const items = installLocalStorage();
    const storage = createTokenStorage('dev');

    await expect(storage.isSignOutPending()).resolves.toBe(false);
    await storage.setSignOutPending(true);

    expect([...items.entries()]).toEqual([['companion_dev_sign_out_pending', '1']]);
    await expect(storage.isSignOutPending()).resolves.toBe(true);
    await expect(createTokenStorage('test').isSignOutPending()).resolves.toBe(false);

    await storage.setSignOutPending(false);

    expect(items.size).toBe(0);
  });
});

describe('almacén de la sesión en el escritorio', () => {
  const DEVICE = { deviceId: 'device-1', credential: 'secreta-1' };

  function setup() {
    const items = installLocalStorage();
    const desktop = createFakeDesktop();
    mockGetDesktop.mockReturnValue(desktop);
    return { items, desktop, storage: createTokenStorage('dev') };
  }

  afterEach(() => mockGetDesktop.mockReturnValue(null));

  it('guarda la sesión en el almacén cifrado, sin correo, y nada en localStorage', async () => {
    const { items, desktop, storage } = setup();
    const summary = createSummary(['catalogo.producto.ver']);

    await storage.write('refresh-secreto', summary);
    await storage.writeDevice('business-1', DEVICE);

    expect(storage).toMatchObject({ transport: 'body', platform: 'windows' });
    await expect(storage.read()).resolves.toMatchObject({ refreshToken: 'refresh-secreto' });
    expect([...desktop.saved.keys()]).toEqual([
      'companion_dev_session',
      'companion_dev_device_business-1',
    ]);
    expect(summary.user.email).toBeTruthy();
    expect([...desktop.saved.values()].join('')).not.toContain(summary.user.email);
    expect(items.size).toBe(0);
  });

  it('salir borra la sesión y conserva el dispositivo', async () => {
    const { desktop, storage } = setup();
    await storage.write('refresh-secreto', createSummary([]));
    await storage.writeDevice('business-1', DEVICE);

    await storage.clear();

    await expect(storage.read()).resolves.toBeNull();
    await expect(storage.readDevice('business-1')).resolves.toEqual(DEVICE);
    expect([...desktop.saved.keys()]).toEqual(['companion_dev_device_business-1']);
  });

  it('si el archivo no se puede descifrar, es un fallo del almacén', async () => {
    const { desktop, storage } = setup();
    desktop.secrets.getItemAsync.mockRejectedValue('dato no válido');

    await expect(storage.read()).rejects.toBeInstanceOf(StorageError);
  });
});
