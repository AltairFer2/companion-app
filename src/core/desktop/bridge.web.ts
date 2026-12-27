import type { DesktopBridge } from './bridge.types';
import { toPrintError } from './printError';
import { loadTauriCore } from './tauriCore';

/** Llama a un comando de `desktop/src-tauri`. */
async function call<Result>(command: string, args?: Record<string, unknown>): Promise<Result> {
  const { invoke } = await loadTauriCore();
  return invoke<Result>(command, args);
}

/** Igual que `call`, para los comandos de la impresora, que fallan con un código. */
async function callPrinter<Result>(
  command: string,
  args?: Record<string, unknown>,
): Promise<Result> {
  try {
    return await call<Result>(command, args);
  } catch (caught) {
    throw toPrintError(caught);
  }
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
  ticketPrinter: {
    list: () => callPrinter<string[]>('list_printers'),
    print: (printer, ticket) => callPrinter<void>('print_ticket', { printer, ticket }),
    openDrawer: (printer) => callPrinter<void>('open_cash_drawer', { printer }),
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
