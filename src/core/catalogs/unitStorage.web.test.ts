import { createUnitStorage } from './unitStorage.web';

describe('copia de las unidades en el navegador', () => {
  it('no guarda nada: la web no abre sin conexión', async () => {
    const storage = createUnitStorage();

    await storage.write([{ id: 1, key: 'pieza', name: 'Pieza' }]);

    await expect(storage.read()).resolves.toBeNull();
  });
});
