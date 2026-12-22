import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import type { LockReason } from './database.types';

/** 256 bits, el tamaño de llave de SQLCipher. */
export const DATABASE_KEY_BYTES = 32;

/** Qué hay en el archivo de una base, visto sin crearlo ni cambiarlo. */
export type DatabaseFile = 'absent' | 'plain' | 'encrypted';

/** Cómo abrir una base con el cifrado activo. */
export type DatabaseEncryption =
  | { kind: 'encrypted'; key: string }
  /** Una base que ya existía en claro: se abre igual, sin migrarla. */
  | { kind: 'plain' }
  | { kind: 'locked'; reason: LockReason };

/** El nombre de una base sin su extensión: de él salen los nombres de lo que la acompaña. */
export function databaseBaseName(dbFilename: string): string {
  return dbFilename.replace(/\.db$/, '');
}

/** Una llave por base: `companion_dev_<negocio>_<persona>.db` → `companion_dev_<negocio>_<persona>_key`. */
export function databaseKeyName(dbFilename: string): string {
  return `${databaseBaseName(dbFilename)}_key`;
}

/**
 * La entrada de SecureStore es el valor exacto que recibe SQLCipher, en uno de
 * dos formatos, y se usa tal como se guardó:
 * - llave cruda `x'<64 hex>'`: la de toda base nueva. SQLCipher la usa sin
 *   derivarla, porque ya son 32 bytes aleatorios;
 * - 64 hex sin más: el formato anterior. SQLCipher la toma como contraseña y la
 *   deriva con PBKDF2. Las bases que ya existen la conservan: los dos formatos
 *   dan llaves distintas, así que cambiarla dejaría la base sin abrir.
 */
const RAW_KEY_ENTRY = /^x'[0-9a-f]{64}'$/;
const PASSPHRASE_KEY_ENTRY = /^[0-9a-f]{64}$/;

/** Si una entrada guardada tiene uno de los dos formatos que abren una base. */
export function isKeyEntry(entry: string): boolean {
  return RAW_KEY_ENTRY.test(entry) || PASSPHRASE_KEY_ENTRY.test(entry);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Crea la llave con el generador seguro del sistema y confirma que quedó guardada. */
async function createKey(name: string): Promise<DatabaseEncryption> {
  const key = `x'${toHex(await getRandomBytesAsync(DATABASE_KEY_BYTES))}'`;
  try {
    await SecureStore.setItemAsync(name, key);
    if ((await SecureStore.getItemAsync(name)) === key) {
      return { kind: 'encrypted', key };
    }
  } catch {
    // Sin poder guardarla, una base cifrada con ella no volvería a abrir.
  }
  return { kind: 'locked', reason: 'failed' };
}

/**
 * Decide cómo abrir una base cuando el cifrado está activo. Solo una base nueva
 * recibe llave: la que ya existe en claro sigue en claro, y la que está cifrada
 * sin su llave no se abre ni se borra. `inspect` mira el archivo sin crearlo, y
 * lanza si no puede asegurar qué hay: entonces la base no se abre ni recibe llave.
 */
export async function resolveEncryption(
  dbFilename: string,
  inspect: (dbFilename: string) => Promise<DatabaseFile>,
): Promise<DatabaseEncryption> {
  const name = databaseKeyName(dbFilename);
  let saved: string | null;
  try {
    saved = await SecureStore.getItemAsync(name);
  } catch {
    return { kind: 'locked', reason: 'failed' };
  }
  if (saved !== null) {
    // Una entrada que no es llave no abre la base, pero tampoco se reemplaza:
    // la base y su cola se conservan y la app muestra el error.
    return isKeyEntry(saved)
      ? { kind: 'encrypted', key: saved }
      : { kind: 'locked', reason: 'failed' };
  }
  let file: DatabaseFile;
  try {
    file = await inspect(dbFilename);
  } catch {
    // Solo una base que seguro no existe recibe llave: lo demás se conserva.
    return { kind: 'locked', reason: 'failed' };
  }
  if (file === 'plain') {
    return { kind: 'plain' };
  }
  if (file === 'encrypted') {
    return { kind: 'locked', reason: 'missingKey' };
  }
  return createKey(name);
}

/** Borra la llave de una base. Solo después de borrar su archivo. */
export function forgetDatabaseKey(dbFilename: string): Promise<void> {
  return SecureStore.deleteItemAsync(databaseKeyName(dbFilename));
}
