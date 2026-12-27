import type { DesktopBridge } from '@/core/desktop';

export interface FakeDesktop extends jest.Mocked<Omit<DesktopBridge, 'secrets'>> {
  readonly secrets: jest.Mocked<DesktopBridge['secrets']>;
  /** Lo que hay guardado en el almacén cifrado, por nombre. */
  readonly saved: Map<string, string>;
}

/** El escritorio en memoria: su navegador regresa con el código `codigo-1` y el `state` pedido. */
export function createFakeDesktop(): FakeDesktop {
  const saved = new Map<string, string>();
  return {
    saved,
    shellVersion: jest.fn(async () => '0.1.0'),
    openCallback: jest.fn(async () => 'http://127.0.0.1:50000/'),
    waitForCallback: jest.fn(async (_url: string, state: string): Promise<string | null> =>
      new URLSearchParams({ state, code: 'codigo-1' }).toString(),
    ),
    cancelCallback: jest.fn(async () => undefined),
    secrets: {
      getItemAsync: jest.fn(async (name: string) => saved.get(name) ?? null),
      setItemAsync: jest.fn(async (name: string, value: string) => void saved.set(name, value)),
      deleteItemAsync: jest.fn(async (name: string) => void saved.delete(name)),
    },
  };
}
