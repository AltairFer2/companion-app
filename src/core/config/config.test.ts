import { ConfigError, parseConfig } from './config';

const VALID_ENV = {
  EXPO_PUBLIC_COMPANION_ENV: 'dev',
  EXPO_PUBLIC_API_URL: 'http://localhost:8000',
};

describe('parseConfig', () => {
  it('devuelve la configuración cuando las variables son válidas', () => {
    expect(parseConfig(VALID_ENV)).toEqual({
      env: 'dev',
      apiUrl: 'http://localhost:8000',
      localDbEncryption: false,
      localDbTransition: false,
    });
  });

  it('acepta el entorno test y una URL https con ruta', () => {
    const config = parseConfig({
      EXPO_PUBLIC_COMPANION_ENV: 'test',
      EXPO_PUBLIC_API_URL: 'https://api.example.com/v1',
    });

    expect(config).toEqual({
      env: 'test',
      apiUrl: 'https://api.example.com/v1',
      localDbEncryption: false,
      localDbTransition: false,
    });
  });

  it('quita espacios y la diagonal final de la URL', () => {
    const config = parseConfig({ ...VALID_ENV, EXPO_PUBLIC_API_URL: ' http://localhost:8000// ' });

    expect(config.apiUrl).toBe('http://localhost:8000');
  });

  it.each(['EXPO_PUBLIC_COMPANION_ENV', 'EXPO_PUBLIC_API_URL'] as const)(
    'falla nombrando la variable cuando falta %s',
    (name) => {
      const parse = () => parseConfig({ ...VALID_ENV, [name]: undefined });

      expect(parse).toThrow(ConfigError);
      expect(parse).toThrow(name);
    },
  );

  it('trata una variable vacía como faltante', () => {
    expect(() => parseConfig({ ...VALID_ENV, EXPO_PUBLIC_API_URL: '   ' })).toThrow(
      'EXPO_PUBLIC_API_URL',
    );
  });

  it('rechaza un entorno que no es dev ni test', () => {
    const parse = () => parseConfig({ ...VALID_ENV, EXPO_PUBLIC_COMPANION_ENV: 'prod' });

    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow('«prod»');
  });

  it.each(['localhost:8000', 'ftp://servidor', 'http://', 'http://con espacio'])(
    'rechaza la URL «%s»',
    (apiUrl) => {
      expect(() => parseConfig({ ...VALID_ENV, EXPO_PUBLIC_API_URL: apiUrl })).toThrow(ConfigError);
    },
  );
});

describe('cifrado de la base local', () => {
  it('se activa con «sqlcipher» en dev', () => {
    const config = parseConfig({ ...VALID_ENV, EXPO_PUBLIC_LOCAL_DB_ENCRYPTION: ' sqlcipher ' });
    expect(config.localDbEncryption).toBe(true);
  });

  it('vacía, la base va en claro', () => {
    expect(
      parseConfig({ ...VALID_ENV, EXPO_PUBLIC_LOCAL_DB_ENCRYPTION: '  ' }).localDbEncryption,
    ).toBe(false);
  });

  it('fuera de dev no se permite', () => {
    const parse = () =>
      parseConfig({
        EXPO_PUBLIC_COMPANION_ENV: 'test',
        EXPO_PUBLIC_API_URL: 'https://api.example.com',
        EXPO_PUBLIC_LOCAL_DB_ENCRYPTION: 'sqlcipher',
      });
    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow('solo se permite en dev');
  });

  it('rechaza otro valor', () => {
    const parse = () => parseConfig({ ...VALID_ENV, EXPO_PUBLIC_LOCAL_DB_ENCRYPTION: 'si' });
    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow('«si»');
  });
});

describe('paso de la base en claro a la cifrada', () => {
  const ENCRYPTED_ENV = { ...VALID_ENV, EXPO_PUBLIC_LOCAL_DB_ENCRYPTION: 'sqlcipher' };

  it('se activa con «requests» junto con el cifrado', () => {
    const config = parseConfig({ ...ENCRYPTED_ENV, EXPO_PUBLIC_LOCAL_DB_TRANSITION: ' requests ' });
    expect(config.localDbTransition).toBe(true);
  });

  it('vacía, una base que ya existe en claro sigue en claro', () => {
    expect(parseConfig(ENCRYPTED_ENV).localDbTransition).toBe(false);
    expect(
      parseConfig({ ...ENCRYPTED_ENV, EXPO_PUBLIC_LOCAL_DB_TRANSITION: ' ' }).localDbTransition,
    ).toBe(false);
  });

  it('sin el cifrado no se permite', () => {
    const parse = () => parseConfig({ ...VALID_ENV, EXPO_PUBLIC_LOCAL_DB_TRANSITION: 'requests' });
    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow('necesita el cifrado activo');
  });

  it('rechaza otro valor', () => {
    const parse = () => parseConfig({ ...ENCRYPTED_ENV, EXPO_PUBLIC_LOCAL_DB_TRANSITION: 'si' });
    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow('«si»');
  });
});

describe('getConfig', () => {
  const originalEnv = { ...process.env };

  // `getConfig` guarda el resultado: cada prueba carga una copia nueva del módulo.
  const loadConfigModule = () => jest.requireActual<typeof import('./config')>('./config');

  beforeEach(() => {
    jest.resetModules();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('lee las variables EXPO_PUBLIC_* del entorno', () => {
    process.env.EXPO_PUBLIC_COMPANION_ENV = 'test';
    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com';
    const { getConfig } = loadConfigModule();

    expect(getConfig()).toEqual({
      env: 'test',
      apiUrl: 'https://api.example.com',
      localDbEncryption: false,
      localDbTransition: false,
    });
  });

  it('valida una sola vez y devuelve siempre la misma configuración', () => {
    process.env.EXPO_PUBLIC_COMPANION_ENV = 'dev';
    process.env.EXPO_PUBLIC_API_URL = 'http://localhost:8000';
    const { getConfig } = loadConfigModule();
    const first = getConfig();

    process.env.EXPO_PUBLIC_API_URL = 'http://otro:9000';

    expect(getConfig()).toBe(first);
  });

  it('falla con un mensaje claro si falta una variable', () => {
    delete process.env.EXPO_PUBLIC_COMPANION_ENV;
    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com';
    const { getConfig } = loadConfigModule();

    expect(() => getConfig()).toThrow('Falta la variable de entorno EXPO_PUBLIC_COMPANION_ENV.');
  });
});
