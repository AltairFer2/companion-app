import { isSQLCipher } from '@op-engineering/op-sqlite';
import { Schema } from '@powersync/common';
import * as SecureStore from 'expo-secure-store';

import { getConfig } from '@/core/config';

import type * as DatabaseModule from './database';
import type { EncryptedTarget } from './database.types';
import { inspectFile, removeFiles } from './databaseFile';
import type { DatabaseFile } from './databaseKey';

/**
 * Qué base entrega la app en Android según la marca del paso y lo que hay en
 * el dispositivo (ADR 0005). SQLite, PowerSync y los archivos son nativos: las
 * pruebas deciden qué responden y revisan qué se les pidió.
 */

interface MockOpened {
  dbFilename: string;
  encryptionKey?: string;
  closed: boolean;
}

/** Cada base que se abrió con PowerSync, en orden. */
const mockOpened: MockOpened[] = [];
/** Lo que la base cifrada tiene anotado de su verificación. */
let mockVerified: number | undefined;
let mockOpenFails = false;
/** Cuántos guardados sin subir tiene la base en claro; `null` si no se pueden contar. */
let mockPending: number | null = 0;

jest.mock('@op-engineering/op-sqlite', () => ({ isSQLCipher: jest.fn(), open: jest.fn() }));
jest.mock('@powersync/react-native', () => ({
  PowerSyncDatabase: jest.fn(
    ({
      database,
    }: {
      database: { dbFilename: string; sqliteOptions?: { encryptionKey: string } };
    }) => {
      const record: MockOpened = {
        dbFilename: database.dbFilename,
        encryptionKey: database.sqliteOptions?.encryptionKey,
        closed: false,
      };
      return {
        init: async () => {
          if (mockOpenFails) {
            throw new Error('file is not a database');
          }
          mockOpened.push(record);
        },
        close: async () => {
          record.closed = true;
        },
        getOptional: async () => (mockVerified === undefined ? null : { verificada: mockVerified }),
        get: async () => {
          if (mockPending === null) {
            throw new Error('database disk image is malformed');
          }
          return { count: mockPending };
        },
      };
    },
  ),
}));
jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: jest.fn(async (length: number) => new Uint8Array(length).fill(7)),
}));
jest.mock('./databaseFile', () => ({ inspectFile: jest.fn(), removeFiles: jest.fn() }));
jest.mock('@/core/config', () => ({ getConfig: jest.fn() }));

// La configuración de las pruebas sustituye la apertura nativa: aquí se prueba la de verdad.
const { openDatabase } = jest.requireActual<typeof DatabaseModule>('./database');

const secureStore = jest.mocked(SecureStore);
const inspect = jest.mocked(inspectFile);
const remove = jest.mocked(removeFiles);

const SCHEMA = new Schema({});
const FILE = 'companion_dev_negocio-1_persona-1.db';
const TARGET = 'companion_dev_negocio-1_persona-1_cifrada.db';
const MARK_NAME = 'companion_dev_negocio-1_persona-1_transition';
const KEY_NAME = 'companion_dev_negocio-1_persona-1_key';
const TARGET_KEY_NAME = 'companion_dev_negocio-1_persona-1_cifrada_key';
const KEY = `x'${'ab'.repeat(32)}'`;
const NEW_KEY = `x'${'07'.repeat(32)}'`;

function configure(localDbEncryption: boolean, localDbTransition = false) {
  jest.mocked(getConfig).mockReturnValue({
    env: 'dev',
    apiUrl: 'http://localhost:8010',
    localDbEncryption,
    localDbTransition,
  });
}

/** Lo que hay en cada archivo del dispositivo. */
function files(plain: DatabaseFile, target: DatabaseFile) {
  inspect.mockImplementation(async (dbFilename) => (dbFilename === TARGET ? target : plain));
}

/** Lo que se escribió o borró en el almacén seguro y en los archivos, en orden. */
function changes(): string[] {
  const calls = [
    ...secureStore.setItemAsync.mock.calls.map(([name, value], index) => ({
      order: secureStore.setItemAsync.mock.invocationCallOrder[index],
      text: `guarda ${name}=${value}`,
    })),
    ...secureStore.deleteItemAsync.mock.calls.map(([name], index) => ({
      order: secureStore.deleteItemAsync.mock.invocationCallOrder[index],
      text: `borra ${name}`,
    })),
    ...remove.mock.calls.map(([name], index) => ({
      order: remove.mock.invocationCallOrder[index],
      text: `borra archivos ${name}`,
    })),
  ];
  return calls.sort((a, b) => a.order - b.order).map(({ text }) => text);
}

async function transitionOf(): Promise<EncryptedTarget> {
  const result = await openDatabase(SCHEMA, FILE);
  if (result.status !== 'ready' || !result.transition) {
    throw new Error('La base no ofreció el paso a cifrada.');
  }
  return result.transition;
}

beforeEach(async () => {
  for (const name of [MARK_NAME, KEY_NAME, TARGET_KEY_NAME]) {
    await SecureStore.deleteItemAsync(name);
  }
  jest.clearAllMocks();
  mockOpened.length = 0;
  mockVerified = undefined;
  mockOpenFails = false;
  mockPending = 0;
  jest.mocked(isSQLCipher).mockReturnValue(true);
  remove.mockResolvedValue(undefined);
  configure(true, true);
});

describe('openDatabase con el cifrado apagado', () => {
  it('abre en claro sin mirar la marca ni los archivos', async () => {
    configure(false);
    const result = await openDatabase(SCHEMA, FILE);
    expect(result).toEqual({ status: 'ready', database: expect.anything() });
    expect(mockOpened).toEqual([{ dbFilename: FILE, encryptionKey: undefined, closed: false }]);
    expect(inspect).not.toHaveBeenCalled();
    expect(secureStore.getItemAsync).not.toHaveBeenCalled();
  });
});

describe('openDatabase con el cifrado activo', () => {
  describe('sin marca y sin base cifrada', () => {
    it('una base en claro sigue en claro y ofrece el paso', async () => {
      files('plain', 'absent');
      const result = await openDatabase(SCHEMA, FILE);
      expect(result).toMatchObject({ status: 'ready', transition: expect.anything() });
      expect(mockOpened).toEqual([{ dbFilename: FILE, encryptionKey: undefined, closed: false }]);
      expect(changes()).toEqual([]);
    });

    it('sin la variable del paso, la base en claro sigue en claro y no lo ofrece', async () => {
      configure(true, false);
      files('plain', 'absent');
      const result = await openDatabase(SCHEMA, FILE);
      expect(result).toEqual({ status: 'ready', database: expect.anything() });
      expect(changes()).toEqual([]);
    });

    it('una base nueva nace cifrada con el nombre de siempre, sin marca', async () => {
      files('absent', 'absent');
      const result = await openDatabase(SCHEMA, FILE);
      expect(result).toMatchObject({ status: 'ready', remove: expect.any(Function) });
      expect(result).not.toHaveProperty('transition');
      expect(mockOpened).toEqual([{ dbFilename: FILE, encryptionKey: NEW_KEY, closed: false }]);
      await expect(SecureStore.getItemAsync(MARK_NAME)).resolves.toBeNull();
    });
  });

  describe('marca ausente con la base cifrada presente', () => {
    it.each<DatabaseFile>(['plain', 'encrypted'])(
      'con otra base al lado (%s): estado ambiguo, no borra, no escribe y no abre ninguna',
      async (plain) => {
        await SecureStore.setItemAsync(TARGET_KEY_NAME, KEY);
        jest.clearAllMocks();
        files(plain, 'encrypted');
        await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
          status: 'locked',
          reason: 'ambiguous',
        });
        expect(changes()).toEqual([]);
        expect(mockOpened).toEqual([]);
        await expect(SecureStore.getItemAsync(TARGET_KEY_NAME)).resolves.toBe(KEY);
      },
    );

    it('sola, con su llave y verificada: se conserva sin entregarla ni reescribir la marca', async () => {
      await SecureStore.setItemAsync(TARGET_KEY_NAME, KEY);
      jest.clearAllMocks();
      mockVerified = 1;
      files('absent', 'encrypted');
      await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
        status: 'locked',
        reason: 'unmarked',
      });
      expect(changes()).toEqual([]);
      // Solo se abrió para leer su anotación, y quedó cerrada.
      expect(mockOpened).toEqual([{ dbFilename: TARGET, encryptionKey: KEY, closed: true }]);
      await expect(SecureStore.getItemAsync(MARK_NAME)).resolves.toBeNull();
      await expect(SecureStore.getItemAsync(TARGET_KEY_NAME)).resolves.toBe(KEY);
    });

    it('sola y sin su llave: queda bloqueada y se conserva', async () => {
      files('absent', 'encrypted');
      await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
        status: 'locked',
        reason: 'missingKey',
      });
      expect(changes()).toEqual([]);
      expect(mockOpened).toEqual([]);
    });

    it.each([
      ['no está verificada', 0, false],
      ['no tiene anotación', undefined, false],
      ['no abre con su llave', 1, true],
    ])('sola y %s: queda bloqueada y se conserva', async (_case, verified, openFails) => {
      await SecureStore.setItemAsync(TARGET_KEY_NAME, KEY);
      jest.clearAllMocks();
      mockVerified = verified;
      mockOpenFails = openFails;
      files('absent', 'encrypted');
      await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
        status: 'locked',
        reason: 'failed',
      });
      expect(changes()).toEqual([]);
      expect(mockOpened.every(({ closed }) => closed)).toBe(true);
      await expect(SecureStore.getItemAsync(TARGET_KEY_NAME)).resolves.toBe(KEY);
    });
  });

  it('si el almacén seguro falla al leer la marca, no decide nada: bloquea y conserva todo', async () => {
    await SecureStore.setItemAsync(MARK_NAME, 'preparando');
    jest.clearAllMocks();
    files('plain', 'encrypted');
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('almacén'));
    await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
      status: 'locked',
      reason: 'failed',
    });
    expect(changes()).toEqual([]);
    expect(mockOpened).toEqual([]);
  });

  it('si un archivo no se puede revisar, tampoco decide nada', async () => {
    await SecureStore.setItemAsync(MARK_NAME, 'preparando');
    jest.clearAllMocks();
    inspect.mockRejectedValue(new Error('unable to open database file'));
    await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
      status: 'locked',
      reason: 'failed',
    });
    expect(changes()).toEqual([]);
  });

  describe('con la marca «preparando» (la app se cerró a medio paso)', () => {
    it('descarta la base cifrada, su llave y la marca, en ese orden, y sigue la base en claro', async () => {
      await SecureStore.setItemAsync(MARK_NAME, 'preparando');
      await SecureStore.setItemAsync(TARGET_KEY_NAME, KEY);
      jest.clearAllMocks();
      files('plain', 'encrypted');
      const result = await openDatabase(SCHEMA, FILE);
      expect(changes()).toEqual([
        `borra archivos ${TARGET}`,
        `borra ${TARGET_KEY_NAME}`,
        `borra ${MARK_NAME}`,
      ]);
      expect(result).toMatchObject({ status: 'ready', transition: expect.anything() });
      expect(mockOpened).toEqual([{ dbFilename: FILE, encryptionKey: undefined, closed: false }]);
    });

    it('si no puede borrar el archivo, conserva la llave y la marca para repetirlo', async () => {
      await SecureStore.setItemAsync(MARK_NAME, 'preparando');
      await SecureStore.setItemAsync(TARGET_KEY_NAME, KEY);
      jest.clearAllMocks();
      files('plain', 'encrypted');
      remove.mockRejectedValueOnce(new Error('disco'));
      await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
        status: 'locked',
        reason: 'failed',
      });
      await expect(SecureStore.getItemAsync(MARK_NAME)).resolves.toBe('preparando');
      await expect(SecureStore.getItemAsync(TARGET_KEY_NAME)).resolves.toBe(KEY);
      expect(mockOpened).toEqual([]);
    });
  });

  describe('con la marca «cifrada»', () => {
    beforeEach(async () => {
      await SecureStore.setItemAsync(MARK_NAME, 'cifrada');
      await SecureStore.setItemAsync(TARGET_KEY_NAME, KEY);
      jest.clearAllMocks();
    });

    it('entrega la base cifrada y retira lo que quede de la base en claro', async () => {
      files('plain', 'encrypted');
      const result = await openDatabase(SCHEMA, FILE);
      expect(changes()).toEqual([`borra archivos ${FILE}`]);
      expect(result).toMatchObject({ status: 'ready', remove: expect.any(Function) });
      expect(result).not.toHaveProperty('transition');
      // La base en claro se abrió solo para contar su cola, y se cerró antes de retirarla.
      expect(mockOpened).toEqual([
        { dbFilename: FILE, encryptionKey: undefined, closed: true },
        { dbFilename: TARGET, encryptionKey: KEY, closed: false },
      ]);
    });

    it('si la base en claro tiene cambios sin subir, no la retira ni entrega ninguna', async () => {
      files('plain', 'encrypted');
      mockPending = 2;
      await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
        status: 'locked',
        reason: 'ambiguous',
      });
      expect(changes()).toEqual([]);
      expect(mockOpened).toEqual([{ dbFilename: FILE, encryptionKey: undefined, closed: true }]);
    });

    it('si no puede contar la cola de la base en claro, no la retira ni entrega ninguna', async () => {
      files('plain', 'encrypted');
      mockPending = null;
      await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
        status: 'locked',
        reason: 'failed',
      });
      expect(changes()).toEqual([]);
      expect(mockOpened).toEqual([{ dbFilename: FILE, encryptionKey: undefined, closed: true }]);
    });

    it('si no pudo retirar la base en claro, entrega igual la cifrada: se reintenta al abrir', async () => {
      files('plain', 'encrypted');
      remove.mockRejectedValueOnce(new Error('disco'));
      const result = await openDatabase(SCHEMA, FILE);
      expect(result).toMatchObject({ status: 'ready' });
      expect(mockOpened.at(-1)).toEqual({ dbFilename: TARGET, encryptionKey: KEY, closed: false });
    });

    it('sin base en claro no borra nada', async () => {
      files('absent', 'encrypted');
      await openDatabase(SCHEMA, FILE);
      expect(changes()).toEqual([]);
      expect(mockOpened).toEqual([{ dbFilename: TARGET, encryptionKey: KEY, closed: false }]);
    });

    it('sin su llave queda bloqueada y se conserva; la base en claro no vuelve a usarse', async () => {
      await SecureStore.deleteItemAsync(TARGET_KEY_NAME);
      jest.clearAllMocks();
      files('absent', 'encrypted');
      await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
        status: 'locked',
        reason: 'missingKey',
      });
      expect(mockOpened).toEqual([]);
    });
  });

  describe('la base cifrada a la que se pasa', () => {
    beforeEach(() => {
      files('plain', 'absent');
    });

    it('escribe la marca «preparando» antes de crear la llave y el archivo', async () => {
      const target = await transitionOf();
      jest.clearAllMocks();
      await target.create();
      expect(changes()).toEqual([
        `guarda ${MARK_NAME}=preparando`,
        `guarda ${TARGET_KEY_NAME}=${NEW_KEY}`,
      ]);
      expect(mockOpened.at(-1)).toEqual({
        dbFilename: TARGET,
        encryptionKey: NEW_KEY,
        closed: false,
      });
    });

    it('al reabrirla vuelve a leer su llave del almacén seguro', async () => {
      const target = await transitionOf();
      await target.create();
      await SecureStore.setItemAsync(TARGET_KEY_NAME, KEY);
      await target.reopen();
      expect(mockOpened.at(-1)).toEqual({ dbFilename: TARGET, encryptionKey: KEY, closed: false });
    });

    it('sin su llave no reabre', async () => {
      const target = await transitionOf();
      await target.create();
      await SecureStore.deleteItemAsync(TARGET_KEY_NAME);
      files('plain', 'encrypted');
      await expect(target.reopen()).rejects.toThrow();
    });

    it('activarla escribe la marca «cifrada»', async () => {
      const target = await transitionOf();
      await target.create();
      await target.activate();
      await expect(SecureStore.getItemAsync(MARK_NAME)).resolves.toBe('cifrada');
    });

    it('descartarla borra su archivo, su llave y la marca, en ese orden', async () => {
      const target = await transitionOf();
      await target.create();
      jest.clearAllMocks();
      await target.discard();
      expect(changes()).toEqual([
        `borra archivos ${TARGET}`,
        `borra ${TARGET_KEY_NAME}`,
        `borra ${MARK_NAME}`,
      ]);
    });
  });

  it('sin SQLCipher en la compilación no abre nada', async () => {
    jest.mocked(isSQLCipher).mockReturnValue(false);
    files('plain', 'absent');
    await expect(openDatabase(SCHEMA, FILE)).resolves.toEqual({
      status: 'locked',
      reason: 'failed',
    });
    expect(mockOpened).toEqual([]);
  });
});
