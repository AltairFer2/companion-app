import { open } from '@op-engineering/op-sqlite';
import { getRandomBytesAsync } from 'expo-crypto';
import { File } from 'expo-file-system';
import { readDirectoryAsync } from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';

import { inspectFile, removeFiles } from './databaseFile';
import { resolveEncryption } from './databaseKey';

// SQLite y el sistema de archivos son nativos: las pruebas deciden qué responden.
jest.mock('@op-engineering/op-sqlite', () => ({
  ANDROID_DATABASE_PATH: '/data/user/0/com.mitsu.companion/databases/',
  open: jest.fn(),
}));
jest.mock('expo-file-system', () => ({ File: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ readDirectoryAsync: jest.fn() }));
jest.mock('expo-crypto', () => ({ getRandomBytesAsync: jest.fn() }));

const openMock = jest.mocked(open);
const readDirectory = jest.mocked(readDirectoryAsync);
const randomBytes = jest.mocked(getRandomBytesAsync);
const secureStore = jest.mocked(SecureStore);

const FILE = 'companion_dev_negocio-1_persona-1.db';
const KEY_NAME = 'companion_dev_negocio-1_persona-1_key';
/** Lo que dice SQLite tanto si el archivo falta como si no se deja abrir. */
const CANT_OPEN = new Error('unable to open database file');

/** Abrir el archivo falla, como cuando no existe o no se puede leer. */
function openFails() {
  openMock.mockImplementation(() => {
    throw CANT_OPEN;
  });
}

/** Una base que abre: `execute` responde según la consulta. */
function opensWith(execute: (sql: string) => Promise<unknown>) {
  const probe = { execute: jest.fn(execute), close: jest.fn() };
  openMock.mockReturnValue(probe as unknown as ReturnType<typeof open>);
  return probe;
}

/** Lo que tiene la carpeta de bases. */
function folderWith(...names: string[]) {
  readDirectory.mockResolvedValue(names);
}

/** Android no pudo listar la carpeta (`listFiles()` devolvió `null`). */
const LIST_FAILED = new Error(
  "Directory 'file:///data/user/0/com.mitsu.companion/databases/' could not be read.",
);

function folderUnreadable() {
  readDirectory.mockRejectedValue(LIST_FAILED);
}

beforeEach(async () => {
  jest.clearAllMocks();
  randomBytes.mockResolvedValue(new Uint8Array(32));
  await SecureStore.deleteItemAsync(KEY_NAME);
});

describe('removeFiles', () => {
  const FOLDER = 'file:///data/user/0/com.mitsu.companion/databases/';
  const FileMock = jest.mocked(File);

  /** Los archivos que hay en la carpeta; borrar uno lo quita, salvo los de `stuck`. */
  function disk(names: string[], stuck: string[] = []) {
    const present = new Set(names);
    const deleted: string[] = [];
    FileMock.mockImplementation((uri) => {
      const name = String(uri).slice(FOLDER.length);
      return {
        get exists() {
          return present.has(name);
        },
        delete: () => {
          if (stuck.includes(name)) {
            throw new Error('disco');
          }
          present.delete(name);
          deleted.push(name);
        },
      } as unknown as File;
    });
    readDirectory.mockImplementation(async () => [...present]);
    return { present, deleted };
  }

  it('borra los diarios primero y el archivo principal al final', async () => {
    const { present, deleted } = disk([FILE, `${FILE}-wal`, `${FILE}-shm`, 'otra_base.db']);
    await removeFiles(FILE);
    expect(deleted).toEqual([`${FILE}-wal`, `${FILE}-shm`, FILE]);
    expect([...present]).toEqual(['otra_base.db']);
  });

  it('lo que no existe no cuenta como falla: se puede repetir', async () => {
    const { deleted } = disk(['otra_base.db']);
    await expect(removeFiles(FILE)).resolves.toBeUndefined();
    expect(deleted).toEqual([]);
  });

  it('si un borrado falla, se detiene con el archivo principal intacto', async () => {
    const { present } = disk([FILE, `${FILE}-wal`, `${FILE}-shm`], [`${FILE}-shm`]);
    await expect(removeFiles(FILE)).rejects.toThrow('disco');
    expect([...present]).toEqual([FILE, `${FILE}-shm`]);
  });

  it('si el sistema dice que no existe pero sigue en la carpeta, falla', async () => {
    disk([]);
    folderWith(FILE);
    await expect(removeFiles(FILE)).rejects.toThrow('sin borrar');
  });

  it('si no se puede listar la carpeta, el borrado no se da por hecho', async () => {
    disk([FILE]);
    folderUnreadable();
    await expect(removeFiles(FILE)).rejects.toBe(LIST_FAILED);
  });
});

describe('inspectFile', () => {
  it('si no abre y no está en la carpeta, está ausente', async () => {
    openFails();
    folderWith('otra_base.db', `${FILE}-shm`);
    await expect(inspectFile(FILE)).resolves.toBe('absent');
    expect(openMock).toHaveBeenCalledWith({ name: FILE, failOnCreate: true });
    expect(readDirectory).toHaveBeenCalledWith(
      'file:///data/user/0/com.mitsu.companion/databases/',
    );
  });

  it('si no abre pero está en la carpeta, es un error y no cuenta como ausente', async () => {
    openFails();
    folderWith(FILE);
    await expect(inspectFile(FILE)).rejects.toBe(CANT_OPEN);
  });

  it('si solo queda su diario, tampoco cuenta como ausente', async () => {
    openFails();
    folderWith(`${FILE}-wal`);
    await expect(inspectFile(FILE)).rejects.toBe(CANT_OPEN);
  });

  it('si la carpeta no se puede listar, es un error y no cuenta como ausente', async () => {
    openFails();
    folderUnreadable();
    await expect(inspectFile(FILE)).rejects.toBe(LIST_FAILED);
  });

  it('una carpeta que se lista vacía sí cuenta como ausente', async () => {
    openFails();
    folderWith();
    await expect(inspectFile(FILE)).resolves.toBe('absent');
  });

  it('un archivo vacío cuenta como ausente', async () => {
    const probe = opensWith(async (sql) =>
      sql === 'PRAGMA page_count' ? { rows: [{ page_count: 0 }] } : { rows: [] },
    );
    await expect(inspectFile(FILE)).resolves.toBe('absent');
    expect(probe.close).toHaveBeenCalled();
  });

  it('una base que se deja leer está en claro', async () => {
    const probe = opensWith(async (sql) =>
      sql === 'PRAGMA page_count' ? { rows: [{ page_count: 4 }] } : { rows: [] },
    );
    await expect(inspectFile(FILE)).resolves.toBe('plain');
    expect(probe.close).toHaveBeenCalled();
  });

  it('una base que SQLite no reconoce está cifrada', async () => {
    const probe = opensWith(async () => {
      throw new Error('[op-sqlite] file is not a database');
    });
    await expect(inspectFile(FILE)).resolves.toBe('encrypted');
    expect(probe.close).toHaveBeenCalled();
  });

  it('otro error al leerla se propaga y cierra la conexión', async () => {
    const probe = opensWith(async () => {
      throw new Error('disk I/O error');
    });
    await expect(inspectFile(FILE)).rejects.toThrow('disk I/O error');
    expect(probe.close).toHaveBeenCalled();
  });
});

describe('un error de acceso al abrir la base (regresión)', () => {
  it('no genera ni reemplaza una llave, y la base queda bloqueada', async () => {
    await SecureStore.setItemAsync('companion_dev_otra_key', 'llave-de-otra-base');
    jest.clearAllMocks();
    openFails();
    folderWith(FILE, `${FILE}-wal`);

    await expect(resolveEncryption(FILE, inspectFile)).resolves.toEqual({
      kind: 'locked',
      reason: 'failed',
    });
    expect(randomBytes).not.toHaveBeenCalled();
    expect(secureStore.setItemAsync).not.toHaveBeenCalled();
    expect(secureStore.deleteItemAsync).not.toHaveBeenCalled();
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toBeNull();
    await expect(SecureStore.getItemAsync('companion_dev_otra_key')).resolves.toBe(
      'llave-de-otra-base',
    );
  });

  it('un fallo al listar la carpeta bloquea la apertura sin generar ni guardar una llave', async () => {
    openFails();
    folderUnreadable();
    await expect(resolveEncryption(FILE, inspectFile)).resolves.toEqual({
      kind: 'locked',
      reason: 'failed',
    });
    expect(randomBytes).not.toHaveBeenCalled();
    expect(secureStore.setItemAsync).not.toHaveBeenCalled();
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toBeNull();
  });

  it('una lectura exitosa sin archivos de esa base permite crear su llave', async () => {
    openFails();
    folderWith('companion_dev_negocio-2_persona-1.db', `${FILE}-shm`);
    await expect(resolveEncryption(FILE, inspectFile)).resolves.toMatchObject({
      kind: 'encrypted',
    });
    expect(randomBytes).toHaveBeenCalledTimes(1);
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(1);
    // Una base nueva guarda su llave cruda: `x'<64 hex>'`.
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toMatch(/^x'[0-9a-f]{64}'$/);
  });
});
