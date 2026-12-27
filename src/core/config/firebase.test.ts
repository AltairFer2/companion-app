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
      emulatorAccount: undefined,
      googleWebClientId: undefined,
      googleDesktopClientId: undefined,
      googleDesktopClientSecret: undefined,
    });
  });

  it('lee el cliente web de Google que usa el selector de Android', () => {
    const config = parseFirebaseConfig(
      { ...VALID_ENV, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: ' 123-abc.apps.googleusercontent.com ' },
      'test',
    );

    expect(config.googleWebClientId).toBe('123-abc.apps.googleusercontent.com');
  });

  it('lee el cliente de escritorio de Google', () => {
    const config = parseFirebaseConfig(
      {
        ...VALID_ENV,
        EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_ID: ' 123-pc.apps.googleusercontent.com ',
        EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_SECRET: ' clave ',
      },
      'test',
    );

    expect(config.googleDesktopClientId).toBe('123-pc.apps.googleusercontent.com');
    expect(config.googleDesktopClientSecret).toBe('clave');
  });

  it('acepta el emulador en dev', () => {
    const config = parseFirebaseConfig(
      { ...VALID_ENV, EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: ' http://127.0.0.1:9099 ' },
      'dev',
    );

    expect(config.emulatorUrl).toBe('http://127.0.0.1:9099');
  });

  it('acepta la cuenta de prueba de Android junto con el emulador', () => {
    const config = parseFirebaseConfig(
      {
        ...VALID_ENV,
        EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:9099',
        EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT: ' prueba@example.com ',
      },
      'dev',
    );

    expect(config.emulatorAccount).toBe('prueba@example.com');
  });

  it('rechaza la cuenta de prueba sin el emulador: con Firebase real la elige Google', () => {
    const parse = () =>
      parseFirebaseConfig(
        { ...VALID_ENV, EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT: 'prueba@example.com' },
        'dev',
      );

    expect(parse).toThrow(ConfigError);
    expect(parse).toThrow('solo sirve con el emulador');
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
