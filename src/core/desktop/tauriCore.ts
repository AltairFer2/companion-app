/** Trae la biblioteca de Tauri solo cuando se usa: el navegador nunca la descarga. */
export const loadTauriCore = () => import('@tauri-apps/api/core');
