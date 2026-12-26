/**
 * La mitad de web de la forma de vender, con un `localStorage` mínimo simulado:
 * las pruebas corren con la plataforma Android, donde no hay navegador.
 */
import { THEME_STORAGE_KEY } from '@/ui/theme/theme.types';

import { saleModeKey } from './saleModeStorage.types';
import { createSaleModeStorage } from './saleModeStorage.web';

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function installStorage({ failing = false } = {}): Map<string, string> {
  const stored = new Map<string, string>();
  const denied = () => {
    throw new Error('almacenamiento bloqueado');
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: failing ? denied : (key: string) => stored.get(key) ?? null,
      setItem: failing ? denied : (key: string, value: string) => stored.set(key, value),
    },
  });
  return stored;
}

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  } else {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  }
});

describe('la forma de vender recordada en el navegador', () => {
  it('sin nada guardado no recuerda ninguna', async () => {
    installStorage();

    await expect(createSaleModeStorage('dev').read()).resolves.toBeNull();
  });

  it('guarda la elegida con la llave de su entorno y la entrega al recargar', async () => {
    const stored = installStorage();

    await createSaleModeStorage('dev').write('quick');

    expect([...stored]).toEqual([['companion_dev_sale_mode', 'quick']]);
    // Otro almacén sobre el mismo navegador, como al recargar la página.
    await expect(createSaleModeStorage('dev').read()).resolves.toBe('quick');
    await expect(createSaleModeStorage('test').read()).resolves.toBeNull();
  });

  it('no toca lo que el navegador recuerda del tema', async () => {
    const stored = installStorage();
    stored.set(THEME_STORAGE_KEY, 'light');

    await createSaleModeStorage('dev').write('quick');

    expect(stored.get(THEME_STORAGE_KEY)).toBe('light');
    expect(saleModeKey('dev')).not.toBe(THEME_STORAGE_KEY);
  });

  it.each(['simple', '', 'light'])(
    'un valor guardado «%s» cuenta como sin recordar',
    async (entry) => {
      installStorage().set(saleModeKey('dev'), entry);

      await expect(createSaleModeStorage('dev').read()).resolves.toBeNull();
    },
  );

  it('si el navegador niega el almacenamiento, lee como sin recordar y guardar no falla', async () => {
    installStorage({ failing: true });
    const storage = createSaleModeStorage('dev');

    await expect(storage.read()).resolves.toBeNull();
    await expect(storage.write('quick')).resolves.toBeUndefined();
  });
});
