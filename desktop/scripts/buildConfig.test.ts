/** @jest-environment node */
import { COMPANION_ENVS } from '@/core/config';

import capability from '../src-tauri/capabilities/main.json';
import base from '../src-tauri/tauri.conf.json';
import { buildConfig, DESKTOP_ENVS } from './buildConfig';

const { csp } = base.app.security;

const DEV = {
  EXPO_PUBLIC_COMPANION_ENV: 'dev',
  EXPO_PUBLIC_API_URL: 'http://localhost:8010',
};
const TEST = {
  EXPO_PUBLIC_COMPANION_ENV: 'test',
  EXPO_PUBLIC_API_URL: 'https://api.example.com/v1',
};

describe('entornos del escritorio', () => {
  it('hay uno por cada entorno de la app', () => {
    expect(Object.keys(DESKTOP_ENVS)).toEqual([...COMPANION_ENVS]);
  });

  it('cada uno tiene su identificador, su nombre y su programa', () => {
    const programs = [base, ...Object.values(DESKTOP_ENVS)];

    expect(new Set(programs.map(({ identifier }) => identifier)).size).toBe(programs.length);
    expect(new Set(programs.map(({ productName }) => productName)).size).toBe(programs.length);
    expect(DESKTOP_ENVS.dev.mainBinaryName).not.toBe(DESKTOP_ENVS.test.mainBinaryName);
  });

  it('los identificadores no cambian: con ellos se encuentran la base local y su cola', () => {
    expect(DESKTOP_ENVS.dev.identifier).toBe('com.mitsu.companion.desktop.dev');
    expect(DESKTOP_ENVS.test.identifier).toBe('com.mitsu.companion.desktop.test');
  });

  it.each([
    ['dev', DEV],
    ['test', TEST],
  ] as const)('en %s la ventana conserva lo suyo y muestra su nombre', (env, variables) => {
    const { app, ...identity } = buildConfig(variables);

    expect(identity).toEqual(DESKTOP_ENVS[env]);
    expect(app.windows).toEqual([{ ...base.app.windows[0], title: DESKTOP_ENVS[env].productName }]);
  });

  it.each([undefined, '', 'prod', 'toString'])('con el entorno «%s» no se compila', (env) => {
    expect(() => buildConfig({ ...DEV, EXPO_PUBLIC_COMPANION_ENV: env })).toThrow(
      'EXPO_PUBLIC_COMPANION_ENV',
    );
  });
});

describe('política de contenido del escritorio', () => {
  it('agrega el origen de la API a los datos y a las imágenes, y a nada más', () => {
    expect(buildConfig(TEST).app.security.csp).toEqual({
      'connect-src': [...csp['connect-src'], 'https://api.example.com'],
      'img-src': [...csp['img-src'], 'https://api.example.com'],
    });
  });

  it('sin la dirección de la API no se compila', () => {
    expect(() => buildConfig({ ...DEV, EXPO_PUBLIC_API_URL: undefined })).toThrow(
      'EXPO_PUBLIC_API_URL',
    );
  });

  it('parte de no permitir nada y solo ejecuta código que viene con la app', () => {
    expect(csp['default-src']).toEqual(["'none'"]);
    expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(csp['worker-src']).toEqual(["'self'"]);
  });

  it('los estilos que la app crea al vuelo son la única excepción a los hashes de Tauri', () => {
    expect(base.app.security.dangerousDisableAssetCspModification).toEqual(['style-src']);
    expect(csp['style-src']).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it('la ventana solo puede pedir la versión', () => {
    expect(capability.permissions).toEqual(['allow-shell-version']);
    expect(capability).not.toHaveProperty('remote');
  });
});
