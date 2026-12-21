import { isSQLCipher, open } from '@op-engineering/op-sqlite';
import type { CommonPowerSyncDatabase, Schema } from '@powersync/common';
import { PowerSyncDatabase } from '@powersync/react-native';

import { getConfig } from '@/core/config';

import type { OpenDatabase } from './database.types';
import { inspectFile } from './databaseFile';
import { forgetDatabaseKey, resolveEncryption } from './databaseKey';

/** Android: SQLite nativo con op-sqlite. Necesita una compilación propia, no Expo Go. */
async function openWith(
  schema: Schema,
  dbFilename: string,
  encryptionKey?: string,
): Promise<CommonPowerSyncDatabase> {
  const database = new PowerSyncDatabase({
    schema,
    database: encryptionKey ? { dbFilename, sqliteOptions: { encryptionKey } } : { dbFilename },
  });
  try {
    await database.init();
  } catch (error) {
    await database.close().catch(() => undefined);
    throw error;
  }
  return database;
}

/**
 * Borra el archivo de una base cifrada, ya cerrada, y después su llave. Primero
 * deja el diario fuera del modo WAL para que no quede un `-wal` suelto. Si algo
 * falla, el archivo y su llave se quedan: la base sigue abriendo.
 */
async function removeEncrypted(dbFilename: string, encryptionKey: string): Promise<void> {
  const db = open({ name: dbFilename, encryptionKey });
  try {
    await db.execute('PRAGMA journal_mode = DELETE');
  } catch (error) {
    db.close();
    throw error;
  }
  db.delete();
  await forgetDatabaseKey(dbFilename);
}

/**
 * Con `EXPO_PUBLIC_LOCAL_DB_ENCRYPTION=sqlcipher` (solo `dev`), una base nueva
 * se cifra con su propia llave en SecureStore; sin la variable, todo va en
 * claro, como en la instalación principal.
 */
export const openDatabase: OpenDatabase = async (schema, dbFilename) => {
  if (!getConfig().localDbEncryption) {
    return { status: 'ready', database: await openWith(schema, dbFilename) };
  }
  if (!isSQLCipher()) {
    return { status: 'locked', reason: 'failed' };
  }
  const encryption = await resolveEncryption(dbFilename, inspectFile);
  if (encryption.kind === 'locked') {
    return { status: 'locked', reason: encryption.reason };
  }
  if (encryption.kind === 'plain') {
    return { status: 'ready', database: await openWith(schema, dbFilename) };
  }
  try {
    const database = await openWith(schema, dbFilename, encryption.key);
    return {
      status: 'ready',
      database,
      remove: () => removeEncrypted(dbFilename, encryption.key),
    };
  } catch {
    return { status: 'locked', reason: 'failed' };
  }
};
