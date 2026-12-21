import type { CommonPowerSyncDatabase, Schema } from '@powersync/common';

/**
 * Por qué una base no abrió. En los dos casos su archivo se conserva sin tocarlo:
 * - `missingKey`: el archivo está cifrado y su llave ya no está en el dispositivo.
 * - `failed`: no abrió por otra razón (la llave no la abre, el almacén seguro
 *   falló o la compilación no trae SQLCipher).
 */
export type LockReason = 'missingKey' | 'failed';

export type OpenedDatabase =
  | {
      status: 'ready';
      /** Ya iniciada: lista para leer, escribir y conectarse. */
      database: CommonPowerSyncDatabase;
      /**
       * Solo una base cifrada lo trae: borra su archivo y su llave. Se llama al
       * cerrar sesión con la cola vacía, con la base ya cerrada.
       */
      remove?: () => Promise<void>;
    }
  | { status: 'locked'; reason: LockReason };

/** Abre e inicia la base local del dispositivo. Cada plataforma usa su motor de SQLite. */
export type OpenDatabase = (schema: Schema, dbFilename: string) => Promise<OpenedDatabase>;
