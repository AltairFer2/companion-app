import { ANDROID_DATABASE_PATH, open } from '@op-engineering/op-sqlite';
import { readDirectoryAsync } from 'expo-file-system/legacy';

import type { DatabaseFile } from './databaseKey';

/** Lo que responde SQLCipher al leer un archivo cifrado sin su llave. */
const NOT_A_DATABASE = 'file is not a database';

/** Los archivos que guardan datos de una base: el principal y sus diarios. */
const DATA_SUFFIXES = ['', '-wal', '-journal'];

/**
 * Si la carpeta de bases tiene algún archivo con datos de esta base. Listar la
 * carpeta no depende de poder leer cada archivo, así que distingue «no existe»
 * de «existe pero no se deja abrir». `readDirectoryAsync` lanza si Android no
 * pudo listarla, en vez de entregar una lista vacía como `Directory.list()`:
 * una carpeta vacía y un fallo al listarla no se confunden.
 */
async function hasDataFiles(dbFilename: string): Promise<boolean> {
  const names = new Set(await readDirectoryAsync(`file://${ANDROID_DATABASE_PATH}`));
  return DATA_SUFFIXES.some((suffix) => names.has(`${dbFilename}${suffix}`));
}

/**
 * Qué hay en el archivo, sin crearlo: abrir sin `SQLITE_OPEN_CREATE` falla si no
 * existe, pero SQLite da el mismo error cuando existe y no se deja abrir. Por
 * eso solo cuenta como ausente si además no aparece en la carpeta, que op-sqlite
 * ya creó al intentar abrir. Si está y no abre, lanza: el archivo se conserva y
 * no recibe llave. Un archivo vacío cuenta como ausente: todavía no guarda nada.
 */
export async function inspectFile(dbFilename: string): Promise<DatabaseFile> {
  let probe: ReturnType<typeof open>;
  try {
    probe = open({ name: dbFilename, failOnCreate: true });
  } catch (error) {
    if (await hasDataFiles(dbFilename)) {
      throw error;
    }
    return 'absent';
  }
  try {
    await probe.execute('SELECT count(*) FROM sqlite_master');
    const pages = await probe.execute('PRAGMA page_count');
    return pages.rows[0]?.page_count === 0 ? 'absent' : 'plain';
  } catch (error) {
    if (String(error).includes(NOT_A_DATABASE)) {
      return 'encrypted';
    }
    throw error;
  } finally {
    probe.close();
  }
}
