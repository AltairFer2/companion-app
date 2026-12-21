import { PowerSyncDatabase } from '@powersync/web';

import type { OpenDatabase } from './database.types';

/**
 * El worker de SQLite y de la sincronización. Lo copia a `public/@powersync`
 * `npm run sync:assets`, que corre antes de levantar la versión web.
 */
const WORKER_PATH = '/@powersync/worker.js';

/** Navegador: SQLite compilado a WebAssembly (wa-sqlite) dentro de un worker. Sin cifrar (ADR 0005). */
export const openDatabase: OpenDatabase = async (schema, dbFilename) => {
  const database = new PowerSyncDatabase({
    schema,
    database: { dbFilename, worker: WORKER_PATH },
    sync: { worker: WORKER_PATH },
  });
  await database.init();
  return { status: 'ready', database };
};
