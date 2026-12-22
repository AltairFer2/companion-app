import type { CommonPowerSyncDatabase, Schema } from '@powersync/common';

/**
 * Por qué una base no abrió. En todos los casos sus archivos se conservan sin tocarlos:
 * - `missingKey`: el archivo está cifrado y su llave ya no está en el dispositivo.
 * - `failed`: no abrió por otra razón (la llave no la abre, el almacén seguro
 *   falló o la compilación no trae SQLCipher).
 * - `ambiguous`: hay una base cifrada y otra con el nombre de siempre, y falta
 *   la marca que dice cuál es la vigente.
 * - `unmarked`: la base cifrada está completa y verificada, pero falta la marca
 *   que la hace la vigente. Recuperarla es una decisión de la persona.
 */
export type LockReason = 'missingKey' | 'failed' | 'ambiguous' | 'unmarked';

/**
 * En qué va el paso de la base en claro a la cifrada (ADR 0005). Se guarda fuera
 * de las dos bases: `preparando` mientras la cifrada todavía no es la vigente y
 * `cifrada` desde que lo es.
 */
export type TransitionMark = 'preparando' | 'cifrada';

/** La base cifrada a la que pasa una base en claro: otro archivo, con su propia llave. */
export interface EncryptedTarget {
  /** Escribe la marca `preparando` y después crea la llave y el archivo. */
  create(): Promise<CommonPowerSyncDatabase>;
  /** Vuelve a leer la llave y abre la base, ya cerrada. */
  reopen(): Promise<CommonPowerSyncDatabase>;
  /** Escribe la marca `cifrada`: desde aquí es la única base que se entrega. */
  activate(): Promise<void>;
  /** Borra el archivo, su llave y la marca, en ese orden. Solo antes de `activate`. */
  discard(): Promise<void>;
}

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
      /** Solo una base en claro que puede pasar a cifrada lo trae. */
      transition?: EncryptedTarget;
    }
  | { status: 'locked'; reason: LockReason };

/** Abre e inicia la base local del dispositivo. Cada plataforma usa su motor de SQLite. */
export type OpenDatabase = (schema: Schema, dbFilename: string) => Promise<OpenedDatabase>;
