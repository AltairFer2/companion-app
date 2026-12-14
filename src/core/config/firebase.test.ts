import { ConfigError } from './config';
import { parseFirebaseConfig } from './firebase';

const VALID_ENV = {
  EXPO_PUBLIC_FIREBASE_API_KEY: 'clave-publica',
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: 'proyecto.firebaseapp.com',
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'proyecto',
};

describe('parseFirebaseConfig', () => {
  it('devuelve la configuración sin emulador cuando no se pide', () => {
    expect(parseFirebaseConfig(VALID_ENV, 'test')).toEqual({
      apiKey: 'clave-publica',
      authDomain: 'proyecto.firebaseapp.com',
      projectId: 'proyecto',
      emulatorUrl: undefined,
    });
  });

  it('acepta el emulador en dev', () => {
    const config = parseFirebaseConfig(
      { ...VALID_ENV, EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: ' http://127.0.0.1:9099 ' },
      'dev',
    );

    expect(config.emulatorUrl).toBe('http://127.0.0.1:9099');
  });

  it('rechaza el emulador fuera de dev: sus tokens no llevan firma', () => {
    const parse = () =>
      parseFirebaseConfig(
        { ...VALID_ENV, EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9099' },
        'test',
      );

    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow('solo se permite en dev');
  });

  it.each([
    'EXPO_PUBLIC_FIREBASE_API_KEY',
    'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
    'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
  ] as const)('falla nombrando la variable cuando falta %s', (name) => {
    const parse = () => parseFirebaseConfig({ ...VALID_ENV, [name]: ' ' }, 'dev');

    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow(name);
  });
});
