import { ANDROID_DATABASE_PATH, open } from '@op-engineering/op-sqlite';
import { File } from 'expo-file-system';
import { readDirectoryAsync } from 'expo-file-system/legacy';

import type { DatabaseFile } from './databaseKey';

/** Lo que responde SQLCipher al leer un archivo cifrado sin su llave. */
const NOT_A_DATABASE = 'file is not a database';

/** Los archivos que guardan datos de una base: el principal y sus diarios. */
const DATA_SUFFIXES = ['', '-wal', '-journal'];

/**
 * En qué orden se borran los archivos de una base: el principal al final. Si el
 * borrado se corta, lo que queda todavía se reconoce como una base y se puede
 * volver a intentar; un diario suelto, sin su archivo principal, no.
 */
const REMOVAL_SUFFIXES = ['-wal', '-shm', '-journal', ''];

const DATABASE_FOLDER = `file://${ANDROID_DATABASE_PATH}`;

/**
 * Si la carpeta de bases tiene algún archivo con datos de esta base. Listar la
 * carpeta no depende de poder leer cada archivo, así que distingue «no existe»
 * de «existe pero no se deja abrir». `readDirectoryAsync` lanza si Android no
 * pudo listarla, en vez de entregar una lista vacía como `Directory.list()`:
 * una carpeta vacía y un fallo al listarla no se confunden.
 */
async function hasDataFiles(dbFilename: string): Promise<boolean> {
  return hasAnyFile(dbFilename, DATA_SUFFIXES);
}

async function hasAnyFile(dbFilename: string, suffixes: string[]): Promise<boolean> {
  const names = new Set(await readDirectoryAsync(DATABASE_FOLDER));
  return suffixes.some((suffix) => names.has(`${dbFilename}${suffix}`));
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

/**
 * Borra los archivos de una base ya cerrada, sin necesitar su llave. Lo que no
 * existe no cuenta como falla, así que se puede repetir.
 *
 * Usa `File` y no `deleteAsync`: este último pide permiso sobre `archivo/..`,
 * que fuera de `files/` y `cache/` Android nunca concede, y la carpeta de bases
 * queda fuera. Como `exists` responde «no» también cuando no pudo mirar, al
 * final se lista la carpeta: si algo sigue ahí, el borrado no se da por hecho.
 */
export async function removeFiles(dbFilename: string): Promise<void> {
  for (const suffix of REMOVAL_SUFFIXES) {
    const file = new File(`${DATABASE_FOLDER}${dbFilename}${suffix}`);
    if (file.exists) {
      file.delete();
    }
  }
  if (await hasAnyFile(dbFilename, REMOVAL_SUFFIXES)) {
    throw new Error('Quedaron archivos de la base sin borrar.');
  }
}
