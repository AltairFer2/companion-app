/**
 * La mitad de web del tema, con un navegador mínimo simulado: las pruebas
 * corren con la plataforma Android, donde no hay `document` ni `localStorage`.
 */
import { THEME_STORAGE_KEY } from './theme.types';
import { themePlatform as webPlatform } from './themePlatform.web';

interface FakeBrowser {
  classes: Set<string>;
  stored: Map<string, string>;
}

type BrowserGlobals = Partial<Pick<typeof globalThis, 'document' | 'localStorage'>>;

const browserGlobals = globalThis as BrowserGlobals;
const originalDocument = browserGlobals.document;
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function installFakeBrowser({ failingStorage = false } = {}): FakeBrowser {
  const browser: FakeBrowser = { classes: new Set(), stored: new Map() };
  const denied = () => {
    throw new Error('almacenamiento bloqueado');
  };

  browserGlobals.document = {
    documentElement: {
      classList: {
        add: (name: string) => browser.classes.add(name),
        remove: (name: string) => browser.classes.delete(name),
        toggle: (name: string, force: boolean) =>
          force ? browser.classes.add(name) : browser.classes.delete(name),
      },
    },
  } as unknown as Document;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: failingStorage ? denied : (key: string) => browser.stored.get(key) ?? null,
      setItem: failingStorage
        ? denied
        : (key: string, value: string) => browser.stored.set(key, value),
    },
  });
  return browser;
}

afterEach(() => {
  jest.useRealTimers();
  browserGlobals.document = originalDocument;
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  } else {
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

describe('tema en web', () => {
  it('recuerda la elección en localStorage con la clave companion_theme', () => {
    const browser = installFakeBrowser();

    webPlatform.store('light');

    expect(THEME_STORAGE_KEY).toBe('companion_theme');
    expect(browser.stored.get('companion_theme')).toBe('light');
    expect(webPlatform.readStored()).toBe('light');
  });

  it('ignora un valor guardado que no es un tema', () => {
    const browser = installFakeBrowser();
    browser.stored.set(THEME_STORAGE_KEY, 'sepia');

    expect(webPlatform.readStored()).toBeNull();
  });

  it('sin nada guardado no impone ningún tema', () => {
    installFakeBrowser();

    expect(webPlatform.readStored()).toBeNull();
  });

  it('si el navegador niega el almacenamiento, el tema sigue funcionando', () => {
    installFakeBrowser({ failingStorage: true });

    expect(webPlatform.readStored()).toBeNull();
    expect(() => webPlatform.store('light')).not.toThrow();
  });

  it('pone en <html> la clase del tema y quita la del otro', () => {
    const browser = installFakeBrowser();

    webPlatform.apply('light', { animate: false });
    expect([...browser.classes]).toEqual(['light']);

    webPlatform.apply('dark', { animate: false });
    expect([...browser.classes]).toEqual(['dark']);
  });

  it('al cambiar de tema desvanece los colores y luego retira la transición', () => {
    jest.useFakeTimers();
    const browser = installFakeBrowser();

    webPlatform.apply('light', { animate: true });
    expect(browser.classes.has('theme-transition')).toBe(true);

    jest.runAllTimers();

    expect(browser.classes.has('theme-transition')).toBe(false);
    expect(browser.classes.has('light')).toBe(true);
  });
});
