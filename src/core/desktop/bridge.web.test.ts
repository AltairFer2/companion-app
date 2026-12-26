import { getDesktop } from './bridge.web';
import { loadTauriCore } from './tauriCore';

const mockInvoke = jest.fn();
jest.mock('./tauriCore', () => ({
  loadTauriCore: jest.fn(() => Promise.resolve({ invoke: mockInvoke })),
}));

function setTauriMark(value: unknown) {
  Object.assign(globalThis, { isTauri: value });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'isTauri');
  mockInvoke.mockReset();
  jest.mocked(loadTauriCore).mockClear();
});

describe('puente con el escritorio', () => {
  it('en el navegador no hay escritorio', () => {
    expect(getDesktop()).toBeNull();
  });

  it('una marca que no puso Tauri no abre el escritorio', () => {
    setTauriMark('true');

    expect(getDesktop()).toBeNull();
  });

  it('la biblioteca de Tauri no se carga hasta llamar a un comando', async () => {
    setTauriMark(true);
    const desktop = getDesktop();
    expect(loadTauriCore).not.toHaveBeenCalled();

    await desktop?.shellVersion();
    expect(loadTauriCore).toHaveBeenCalledTimes(1);
  });

  it('en la ventana de escritorio pide la versión con su comando', async () => {
    setTauriMark(true);
    mockInvoke.mockResolvedValue('0.1.0');

    await expect(getDesktop()?.shellVersion()).resolves.toBe('0.1.0');
    expect(mockInvoke).toHaveBeenCalledWith('shell_version');
  });

  it('si el comando falla, el error llega a quien llamó', async () => {
    setTauriMark(true);
    mockInvoke.mockRejectedValue(new Error('no permitido'));

    await expect(getDesktop()?.shellVersion()).rejects.toThrow('no permitido');
  });
});
