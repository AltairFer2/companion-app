import * as SecureStore from 'expo-secure-store';

import { createUnitStorage } from './unitStorage';
import { unitsKey } from './unitStorage.types';

const secureStore = jest.mocked(SecureStore);

const UNITS = [
  { id: 1, key: 'pieza', name: 'Pieza', abbreviation: 'pza', allows_decimals: false },
  { id: 2, key: 'kilogramo', name: 'Kilogramo', abbreviation: 'kg', allows_decimals: true },
];

describe('copia de las unidades en Android', () => {
  afterEach(async () => {
    await SecureStore.deleteItemAsync(unitsKey('dev'));
    await SecureStore.deleteItemAsync(unitsKey('test'));
  });

  it('sin copia guardada no entrega unidades', async () => {
    await expect(createUnitStorage('dev').read()).resolves.toBeNull();
  });

  it('guarda las unidades en una sola entrada y las entrega al abrir de nuevo', async () => {
    await createUnitStorage('dev').write(UNITS);

    expect(secureStore.setItemAsync).toHaveBeenLastCalledWith(
      'companion_dev_units',
      JSON.stringify(UNITS),
    );
    // Otro almacén sobre el mismo equipo, como al abrir la app otra vez.
    await expect(createUnitStorage('dev').read()).resolves.toEqual(UNITS);
  });

  it('la copia de un entorno no se lee desde otro', async () => {
    await createUnitStorage('dev').write(UNITS);

    await expect(createUnitStorage('test').read()).resolves.toBeNull();
  });

  it('una descarga nueva reemplaza la copia anterior', async () => {
    const storage = createUnitStorage('dev');
    await storage.write(UNITS);
    await storage.write([UNITS[0]]);

    await expect(storage.read()).resolves.toEqual([UNITS[0]]);
  });

  it.each([
    ['un texto que no es JSON', 'pieza, kilogramo'],
    ['algo que no es una lista', JSON.stringify({ units: UNITS })],
    ['una fila sin nombre', JSON.stringify([{ id: 1, key: 'pieza' }])],
    ['una fila con el id como texto', JSON.stringify([{ id: '1', key: 'pieza', name: 'Pieza' }])],
  ])('una entrada con %s cuenta como sin copia', async (_case, entry) => {
    await SecureStore.setItemAsync(unitsKey('dev'), entry);

    await expect(createUnitStorage('dev').read()).resolves.toBeNull();
  });

  it('si el almacén del equipo falla al leer, cuenta como sin copia', async () => {
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('almacén dañado'));

    await expect(createUnitStorage('dev').read()).resolves.toBeNull();
  });

  it('si el almacén del equipo falla al guardar, no interrumpe a quien descargó', async () => {
    secureStore.setItemAsync.mockRejectedValueOnce(new Error('almacén lleno'));

    await expect(createUnitStorage('dev').write(UNITS)).resolves.toBeUndefined();
    await expect(createUnitStorage('dev').read()).resolves.toBeNull();
  });
});
