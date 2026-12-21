import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import type { DatabaseFile } from './databaseKey';
import {
  DATABASE_KEY_BYTES,
  databaseKeyName,
  forgetDatabaseKey,
  resolveEncryption,
} from './databaseKey';

// El generador del sistema no existe en las pruebas: entrega bytes conocidos.
jest.mock('expo-crypto', () => ({ getRandomBytesAsync: jest.fn() }));

const randomBytes = jest.mocked(getRandomBytesAsync);
const secureStore = jest.mocked(SecureStore);

const FILE = 'companion_dev_negocio-1_persona-1.db';
const KEY_NAME = 'companion_dev_negocio-1_persona-1_key';
const BYTES = Uint8Array.from({ length: DATABASE_KEY_BYTES }, (_, index) => index);
const HEX_KEY = Array.from(BYTES, (byte) => byte.toString(16).padStart(2, '0')).join('');
const RAW_KEY = `x'${HEX_KEY}'`;

/** Lo que hay en el archivo; cuenta cuántas veces se miró. */
function fileWith(state: DatabaseFile) {
  return jest.fn(async (_dbFilename: string) => state);
}

beforeEach(async () => {
  jest.clearAllMocks();
  randomBytes.mockResolvedValue(BYTES);
  await SecureStore.deleteItemAsync(KEY_NAME);
});

describe('databaseKeyName', () => {
  it('es una llave por base, con el nombre del archivo', () => {
    expect(databaseKeyName(FILE)).toBe(KEY_NAME);
  });
});

describe('resolveEncryption', () => {
  it('una base nueva recibe 32 bytes del generador seguro, guardados como llave cruda', async () => {
    const result = await resolveEncryption(FILE, fileWith('absent'));
    expect(randomBytes).toHaveBeenCalledWith(DATABASE_KEY_BYTES);
    expect(result).toEqual({ kind: 'encrypted', key: RAW_KEY });
    expect(HEX_KEY).toHaveLength(DATABASE_KEY_BYTES * 2);
    // Una sola entrada, con el valor exacto que recibe SQLCipher.
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toBe(RAW_KEY);
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['cruda', RAW_KEY],
    ['del formato anterior', HEX_KEY],
  ])(
    'con su llave %s guardada, la usa tal cual sin mirar el archivo ni crear otra',
    async (_format, saved) => {
      await SecureStore.setItemAsync(KEY_NAME, saved);
      const inspect = fileWith('encrypted');
      await expect(resolveEncryption(FILE, inspect)).resolves.toEqual({
        kind: 'encrypted',
        key: saved,
      });
      expect(inspect).not.toHaveBeenCalled();
      expect(randomBytes).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['vacía', ''],
    ['con otro texto', 'llave-guardada'],
    ['corta', HEX_KEY.slice(2)],
    ['en mayúsculas', HEX_KEY.toUpperCase()],
    ['cruda sin cerrar', `x'${HEX_KEY}`],
    ['cruda con la X mayúscula', `X'${HEX_KEY}'`],
  ])('una entrada %s no abre la base ni se reemplaza', async (_case, saved) => {
    await SecureStore.setItemAsync(KEY_NAME, saved);
    secureStore.setItemAsync.mockClear();
    const inspect = fileWith('encrypted');
    await expect(resolveEncryption(FILE, inspect)).resolves.toEqual({
      kind: 'locked',
      reason: 'failed',
    });
    expect(inspect).not.toHaveBeenCalled();
    expect(randomBytes).not.toHaveBeenCalled();
    expect(secureStore.setItemAsync).not.toHaveBeenCalled();
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toBe(saved);
  });

  it('una base que ya existía en claro sigue en claro: no se migra ni recibe llave', async () => {
    await expect(resolveEncryption(FILE, fileWith('plain'))).resolves.toEqual({ kind: 'plain' });
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toBeNull();
  });

  it('una base cifrada sin su llave no se abre y no recibe otra llave', async () => {
    await expect(resolveEncryption(FILE, fileWith('encrypted'))).resolves.toEqual({
      kind: 'locked',
      reason: 'missingKey',
    });
    expect(randomBytes).not.toHaveBeenCalled();
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toBeNull();
  });

  it('si SecureStore no se puede leer, no crea una llave nueva', async () => {
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('almacén de llaves inválido'));
    const inspect = fileWith('absent');
    await expect(resolveEncryption(FILE, inspect)).resolves.toEqual({
      kind: 'locked',
      reason: 'failed',
    });
    expect(inspect).not.toHaveBeenCalled();
    expect(randomBytes).not.toHaveBeenCalled();
  });

  it('si la llave nueva no se pudo guardar, la base no se crea', async () => {
    secureStore.setItemAsync.mockRejectedValueOnce(new Error('sin espacio'));
    await expect(resolveEncryption(FILE, fileWith('absent'))).resolves.toEqual({
      kind: 'locked',
      reason: 'failed',
    });
  });

  it('si al releerla no es la misma, la base no se crea', async () => {
    secureStore.setItemAsync.mockResolvedValueOnce(undefined);
    await expect(resolveEncryption(FILE, fileWith('absent'))).resolves.toEqual({
      kind: 'locked',
      reason: 'failed',
    });
  });

  it('si no se puede mirar el archivo, queda bloqueada sin crear la llave', async () => {
    const inspect = jest.fn(async () => {
      throw new Error('disco');
    });
    await expect(resolveEncryption(FILE, inspect)).resolves.toEqual({
      kind: 'locked',
      reason: 'failed',
    });
    expect(randomBytes).not.toHaveBeenCalled();
    expect(secureStore.setItemAsync).not.toHaveBeenCalled();
  });
});

describe('forgetDatabaseKey', () => {
  it('borra solo la llave de esa base', async () => {
    await SecureStore.setItemAsync(KEY_NAME, 'llave');
    await SecureStore.setItemAsync('companion_dev_otra_key', 'otra');
    await forgetDatabaseKey(FILE);
    await expect(SecureStore.getItemAsync(KEY_NAME)).resolves.toBeNull();
    await expect(SecureStore.getItemAsync('companion_dev_otra_key')).resolves.toBe('otra');
  });
});
