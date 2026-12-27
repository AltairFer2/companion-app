import { PowerSyncDatabase } from '@powersync/web';

import { getDesktop } from '@/core/desktop';

import type { OpenDatabase } from './database.types';

/**
 * El worker de SQLite y de la sincronización. Lo copia a `public/@powersync`
 * `npm run sync:assets`, que corre antes de levantar la versión web.
 */
const WORKER_PATH = '/@powersync/worker.js';

/**
 * En el escritorio cada ventana lleva su propia conexión (ADR 0006): en WebView2, el
 * worker compartido entre pestañas deja de responder si la página se recarga. El
 * navegador conserva el suyo.
 */
const DESKTOP_CONNECTION = { enableMultiTabs: false };

/**
 * Pide que la base no se borre cuando falte espacio en disco: ahí están las ventas sin
 * subir. Puede negarse, sobre todo la primera vez, así que se pide en cada apertura; sin
 * el permiso se trabaja igual.
 */
async function requestPersistence(): Promise<void> {
  try {
    await navigator.storage.persist();
  } catch {
    // Esta versión de WebView2 no lo ofrece o falló: no impide abrir la base.
  }
}

/** Navegador y escritorio: SQLite compilado a WebAssembly (wa-sqlite) dentro de un worker. Sin cifrar (ADR 0005). */
export const openDatabase: OpenDatabase = async (schema, dbFilename) => {
  const isDesktop = getDesktop() !== null;
  const database = new PowerSyncDatabase({
    schema,
    database: { dbFilename, worker: WORKER_PATH, ...(isDesktop && DESKTOP_CONNECTION) },
    sync: { worker: WORKER_PATH },
  });
  await database.init();
  if (isDesktop) {
    void requestPersistence();
  }
  return { status: 'ready', database };
};
