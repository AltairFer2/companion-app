import { isSQLCipher, open } from '@op-engineering/op-sqlite';
import type { CommonPowerSyncDatabase, Schema } from '@powersync/common';
import { PowerSyncDatabase } from '@powersync/react-native';

import { getConfig } from '@/core/config';

import type { EncryptedTarget, LockReason, OpenDatabase, OpenedDatabase } from './database.types';
import { inspectFile, removeFiles } from './databaseFile';
import type { DatabaseFile } from './databaseKey';
import { forgetDatabaseKey, resolveEncryption } from './databaseKey';
import { chooseDatabase, isVerified } from './transition';
import { clearMark, encryptedFilename, readMark, writeMark } from './transitionMark';
import { pendingSaves } from './upload';

const FAILED: OpenedDatabase = { status: 'locked', reason: 'failed' };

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
 * Abre una base según su llave y su archivo: cifrada, en claro si ya existía
 * así, o bloqueada. Solo la que abre en claro puede pasar a cifrada.
 */
async function openResolved(
  schema: Schema,
  dbFilename: string,
  file: DatabaseFile,
  transition?: EncryptedTarget,
): Promise<OpenedDatabase> {
  const encryption = await resolveEncryption(dbFilename, async () => file);
  if (encryption.kind === 'locked') {
    return { status: 'locked', reason: encryption.reason };
  }
  if (encryption.kind === 'plain') {
    const database = await openWith(schema, dbFilename);
    return transition ? { status: 'ready', database, transition } : { status: 'ready', database };
  }
  const database = await openWith(schema, dbFilename, encryption.key);
  return {
    status: 'ready',
    database,
    remove: () => removeEncrypted(dbFilename, encryption.key),
  };
}

/**
 * Descarta la base cifrada que no llegó a ser la vigente: su archivo, su llave
 * y la marca, en ese orden. Si se corta, la marca sigue ahí y se repite.
 */
async function discardTarget(dbFilename: string): Promise<void> {
  const target = encryptedFilename(dbFilename);
  await removeFiles(target);
  await forgetDatabaseKey(target);
  await clearMark(dbFilename);
}

function encryptedTarget(schema: Schema, dbFilename: string): EncryptedTarget {
  const target = encryptedFilename(dbFilename);
  const openTarget = async () => {
    const encryption = await resolveEncryption(target, inspectFile);
    if (encryption.kind !== 'encrypted') {
      throw new Error('La base cifrada no tiene una llave con la que abrir.');
    }
    return openWith(schema, target, encryption.key);
  };
  return {
    create: async () => {
      await writeMark(dbFilename, 'preparando');
      return openTarget();
    },
    reopen: openTarget,
    activate: () => writeMark(dbFilename, 'cifrada'),
    discard: () => discardTarget(dbFilename),
  };
}

/**
 * Por qué no se entrega una base cifrada que quedó sin marca y sin base en
 * claro. Solo la que abre con su llave y está verificada se distingue: es la
 * que una persona puede decidir recuperar.
 */
async function unmarkedReason(
  schema: Schema,
  target: string,
  file: DatabaseFile,
): Promise<LockReason> {
  const encryption = await resolveEncryption(target, async () => file);
  if (encryption.kind !== 'encrypted') {
    return encryption.kind === 'locked' ? encryption.reason : 'failed';
  }
  const database = await openWith(schema, target, encryption.key);
  try {
    return (await isVerified(database)) ? 'unmarked' : 'failed';
  } finally {
    await database.close();
  }
}

/**
 * Si la base en claro que se va a retirar guarda cambios sin subir. La que deja
 * el paso nunca los tiene; una que volvió a crear una compilación sin cifrado,
 * sí. Si no se puede contar, lanza: sin saberlo no se retira.
 */
async function holdsPendingSaves(schema: Schema, dbFilename: string): Promise<boolean> {
  const database = await openWith(schema, dbFilename);
  try {
    return (await pendingSaves(database)) > 0;
  } finally {
    await database.close();
  }
}

/**
 * Con el cifrado activo, la marca del paso y los dos archivos deciden qué base
 * se entrega (`chooseDatabase`). Si la marca o un archivo no se pueden leer, no
 * se decide nada: la base queda bloqueada y todo se conserva.
 */
async function openEncryptionAware(
  schema: Schema,
  dbFilename: string,
  canMove: boolean,
): Promise<OpenedDatabase> {
  const target = encryptedFilename(dbFilename);
  const mark = await readMark(dbFilename);
  const plainFile = await inspectFile(dbFilename);
  const targetFile = await inspectFile(target);
  const choice = chooseDatabase(mark, plainFile, targetFile);
  if (choice.use === 'none') {
    const reason =
      choice.reason === 'unmarked'
        ? await unmarkedReason(schema, target, targetFile)
        : choice.reason;
    return { status: 'locked', reason };
  }
  if (choice.use === 'target') {
    if (choice.removePlain) {
      if (await holdsPendingSaves(schema, dbFilename)) {
        // Retirarla perdería esos cambios y entregar la cifrada los dejaría atrás.
        return { status: 'locked', reason: 'ambiguous' };
      }
      // Si no se pudo, se reintenta en la siguiente apertura: ya no se usa.
      await removeFiles(dbFilename).catch(() => undefined);
    }
    return openResolved(schema, target, targetFile);
  }
  if (choice.discardTarget) {
    await discardTarget(dbFilename);
  }
  return openResolved(
    schema,
    dbFilename,
    plainFile,
    canMove ? encryptedTarget(schema, dbFilename) : undefined,
  );
}

/**
 * Con `EXPO_PUBLIC_LOCAL_DB_ENCRYPTION=sqlcipher` (solo `dev`), una base nueva
 * se cifra con su propia llave en SecureStore; sin la variable, todo va en
 * claro, como en la instalación principal. Una base que ya existe en claro
 * sigue en claro, salvo que además esté `EXPO_PUBLIC_LOCAL_DB_TRANSITION`:
 * entonces se ofrece su paso a una cifrada.
 */
export const openDatabase: OpenDatabase = async (schema, dbFilename) => {
  const { localDbEncryption, localDbTransition } = getConfig();
  if (!localDbEncryption) {
    return { status: 'ready', database: await openWith(schema, dbFilename) };
  }
  if (!isSQLCipher()) {
    return FAILED;
  }
  try {
    return await openEncryptionAware(schema, dbFilename, localDbTransition);
  } catch {
    return FAILED;
  }
};
