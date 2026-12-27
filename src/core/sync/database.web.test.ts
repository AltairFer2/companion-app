import { Schema } from '@powersync/common';
import { PowerSyncDatabase } from '@powersync/web';

import { getDesktop } from '@/core/desktop';
import { createFakeDesktop } from '@/core/testing/desktop';

import { openDatabase } from './database.web';

/** Con qué opciones abre la base cada plataforma web, y qué le pide al almacén (ADR 0006). */

const mockInit = jest.fn();
jest.mock('@powersync/web', () => ({
  PowerSyncDatabase: jest.fn(() => ({ init: mockInit })),
}));
jest.mock('@/core/desktop', () => ({ getDesktop: jest.fn() }));

const SCHEMA = new Schema({});
const FILE = 'companion_dev_negocio-1_persona-1.db';
const WORKER = '/@powersync/worker.js';

const persist = jest.fn();
const originalStorage = Object.getOwnPropertyDescriptor(navigator, 'storage');

function setStorage(value: unknown) {
  Object.defineProperty(navigator, 'storage', { value, configurable: true });
}

function setDesktop(isDesktop: boolean) {
  jest.mocked(getDesktop).mockReturnValue(isDesktop ? createFakeDesktop() : null);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockInit.mockResolvedValue(undefined);
  persist.mockResolvedValue(true);
  setStorage({ persist });
});

afterAll(() => {
  if (originalStorage) {
    Object.defineProperty(navigator, 'storage', originalStorage);
  } else {
    Reflect.deleteProperty(navigator, 'storage');
  }
});

describe('en el navegador', () => {
  it('conserva la conexión compartida entre pestañas y no pide nada al almacén', async () => {
    setDesktop(false);

    await expect(openDatabase(SCHEMA, FILE)).resolves.toMatchObject({ status: 'ready' });

    expect(PowerSyncDatabase).toHaveBeenCalledWith({
      schema: SCHEMA,
      database: { dbFilename: FILE, worker: WORKER },
      sync: { worker: WORKER },
    });
    expect(persist).not.toHaveBeenCalled();
  });
});

describe('en el escritorio', () => {
  beforeEach(() => setDesktop(true));

  it('cada ventana lleva su propia conexión', async () => {
    await openDatabase(SCHEMA, FILE);

    expect(PowerSyncDatabase).toHaveBeenCalledWith({
      schema: SCHEMA,
      database: { dbFilename: FILE, worker: WORKER, enableMultiTabs: false },
      sync: { worker: WORKER },
    });
  });

  it('pide conservar el almacén en cada apertura, con la base ya iniciada', async () => {
    await openDatabase(SCHEMA, FILE);
    await openDatabase(SCHEMA, FILE);

    expect(persist).toHaveBeenCalledTimes(2);
    expect(mockInit.mock.invocationCallOrder[0]).toBeLessThan(persist.mock.invocationCallOrder[0]);
  });

  it.each([
    ['lo niega', () => persist.mockResolvedValue(false)],
    ['falla', () => persist.mockRejectedValue(new Error('sin permiso'))],
    ['no responde', () => persist.mockReturnValue(new Promise(() => undefined))],
    ['no sabe conservarlo', () => setStorage({})],
    ['no existe', () => setStorage(undefined)],
  ])('si el almacén %s, la base abre igual', async (_case, arrange) => {
    arrange();

    await expect(openDatabase(SCHEMA, FILE)).resolves.toMatchObject({ status: 'ready' });
  });

  it('si la base no inicia, el error llega a quien la abrió', async () => {
    mockInit.mockRejectedValue(new Error('no abrió'));

    await expect(openDatabase(SCHEMA, FILE)).rejects.toThrow('no abrió');
    expect(persist).not.toHaveBeenCalled();
  });
});
