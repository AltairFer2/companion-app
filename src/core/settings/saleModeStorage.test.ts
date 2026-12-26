import * as SecureStore from 'expo-secure-store';

import { createSaleModeStorage } from './saleModeStorage';
import { DEFAULT_SALE_MODE, saleModeKey } from './saleModeStorage.types';

const secureStore = jest.mocked(SecureStore);

describe('la forma de vender recordada en Android', () => {
  afterEach(async () => {
    await SecureStore.deleteItemAsync(saleModeKey('dev'));
    await SecureStore.deleteItemAsync(saleModeKey('test'));
  });

  it('de fábrica se vende de la forma completa', () => {
    expect(DEFAULT_SALE_MODE).toBe('full');
  });

  it('sin nada guardado no recuerda ninguna', async () => {
    await expect(createSaleModeStorage('dev').read()).resolves.toBeNull();
  });

  it('guarda la elegida en una sola entrada y la entrega al abrir de nuevo', async () => {
    await createSaleModeStorage('dev').write('quick');

    expect(secureStore.setItemAsync).toHaveBeenLastCalledWith('companion_dev_sale_mode', 'quick');
    // Otro almacén sobre el mismo equipo, como al abrir la app otra vez.
    await expect(createSaleModeStorage('dev').read()).resolves.toBe('quick');
  });

  it('volver a la completa reemplaza lo recordado', async () => {
    const storage = createSaleModeStorage('dev');
    await storage.write('quick');
    await storage.write('full');

    await expect(storage.read()).resolves.toBe('full');
  });

  it('la de un entorno no se lee desde otro', async () => {
    await createSaleModeStorage('dev').write('quick');

    await expect(createSaleModeStorage('test').read()).resolves.toBeNull();
  });

  it.each([
    ['un valor que no existe', 'simple'],
    ['otra forma de escribirla', 'QUICK'],
    ['un objeto', JSON.stringify({ mode: 'quick' })],
  ])('una entrada con %s cuenta como sin recordar', async (_case, entry) => {
    await SecureStore.setItemAsync(saleModeKey('dev'), entry);

    await expect(createSaleModeStorage('dev').read()).resolves.toBeNull();
  });

  it('si el almacén del equipo falla al leer, cuenta como sin recordar', async () => {
    await createSaleModeStorage('dev').write('quick');
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('almacén dañado'));

    await expect(createSaleModeStorage('dev').read()).resolves.toBeNull();
  });

  it('si el almacén del equipo falla al guardar, no falla hacia afuera', async () => {
    secureStore.setItemAsync.mockRejectedValueOnce(new Error('almacén lleno'));

    await expect(createSaleModeStorage('dev').write('quick')).resolves.toBeUndefined();
    await expect(createSaleModeStorage('dev').read()).resolves.toBeNull();
  });
});
