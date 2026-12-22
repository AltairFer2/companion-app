import * as SecureStore from 'expo-secure-store';

import {
  clearMark,
  encryptedFilename,
  readMark,
  transitionMarkName,
  writeMark,
} from './transitionMark';

const secureStore = jest.mocked(SecureStore);

const FILE = 'companion_dev_negocio-1_persona-1.db';
const MARK_NAME = 'companion_dev_negocio-1_persona-1_transition';

beforeEach(async () => {
  jest.clearAllMocks();
  await SecureStore.deleteItemAsync(MARK_NAME);
});

describe('nombres', () => {
  it('la base cifrada es otro archivo, y la marca, otra entrada junto a la llave', () => {
    expect(encryptedFilename(FILE)).toBe('companion_dev_negocio-1_persona-1_cifrada.db');
    expect(transitionMarkName(FILE)).toBe(MARK_NAME);
  });
});

describe('marca del paso', () => {
  it('una base sin marca responde null', async () => {
    await expect(readMark(FILE)).resolves.toBeNull();
  });

  it.each(['preparando', 'cifrada'] as const)('guarda y lee «%s»', async (mark) => {
    await writeMark(FILE, mark);
    await expect(SecureStore.getItemAsync(MARK_NAME)).resolves.toBe(mark);
    await expect(readMark(FILE)).resolves.toBe(mark);
  });

  it('borrarla la deja sin marca', async () => {
    await writeMark(FILE, 'preparando');
    await clearMark(FILE);
    await expect(readMark(FILE)).resolves.toBeNull();
  });

  it('un fallo del almacén seguro al leer no cuenta como marca ausente', async () => {
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('almacén'));
    await expect(readMark(FILE)).rejects.toThrow('almacén');
  });

  it('una entrada que no es una marca tampoco', async () => {
    await SecureStore.setItemAsync(MARK_NAME, 'otra-cosa');
    await expect(readMark(FILE)).rejects.toThrow();
  });

  it('si la marca no quedó guardada, escribirla falla', async () => {
    secureStore.setItemAsync.mockResolvedValueOnce(undefined);
    await expect(writeMark(FILE, 'cifrada')).rejects.toThrow();
  });
});
