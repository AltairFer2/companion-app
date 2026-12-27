import type { DesktopBridge } from './bridge.types';
import { loadTauriCore } from './tauriCore';

/** Llama a un comando de `desktop/src-tauri`. */
async function call<Result>(command: string, args?: Record<string, unknown>): Promise<Result> {
  const { invoke } = await loadTauriCore();
  return invoke<Result>(command, args);
}

const desktop: DesktopBridge = {
  shellVersion: () => call<string>('shell_version'),
  openCallback: async () => `http://127.0.0.1:${await call<number>('auth_callback_start')}/`,
  waitForCallback: (url, state) => call<string | null>('auth_callback_wait', { url, state }),
  cancelCallback: () => call<void>('auth_callback_cancel'),
  secrets: {
    getItemAsync: (name) => call<string | null>('secret_read', { name }),
    setItemAsync: (name, value) => call<void>('secret_write', { name, value }),
    deleteItemAsync: (name) => call<void>('secret_delete', { name }),
  },
};

/** La marca que Tauri pone en su ventana antes de cargar la página. */
function isDesktop(): boolean {
  return (globalThis as { isTauri?: unknown }).isTauri === true;
}

/**
 * El único acceso a la app de escritorio, o `null` en el navegador. Quien lo use
 * decide qué hacer sin ella: `getDesktop()?.shellVersion()`.
 */
export function getDesktop(): DesktopBridge | null {
  return isDesktop() ? desktop : null;
}
