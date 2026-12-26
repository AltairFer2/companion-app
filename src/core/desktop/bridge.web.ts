import type { DesktopBridge } from './bridge.types';
import { loadTauriCore } from './tauriCore';

/** Llama a un comando de `desktop/src-tauri`. */
async function call<Result>(command: string): Promise<Result> {
  const { invoke } = await loadTauriCore();
  return invoke<Result>(command);
}

const desktop: DesktopBridge = {
  shellVersion: () => call<string>('shell_version'),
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
