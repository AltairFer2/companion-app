/** @jest-environment node */
import capability from '../src-tauri/capabilities/main.json';
import { app } from '../src-tauri/tauri.conf.json';
import { apiAccess } from './apiAccess';

const { csp } = app.security;

describe('política de contenido del escritorio', () => {
  it('agrega el origen de la API a los datos y a las imágenes, y a nada más', () => {
    const { app: patch } = apiAccess('https://api.example.com/v1');

    expect(patch.security.csp).toEqual({
      'connect-src': [...csp['connect-src'], 'https://api.example.com'],
      'img-src': [...csp['img-src'], 'https://api.example.com'],
    });
  });

  it('sin la dirección de la API no se compila', () => {
    expect(() => apiAccess(undefined)).toThrow('EXPO_PUBLIC_API_URL');
  });

  it('parte de no permitir nada y solo ejecuta código que viene con la app', () => {
    expect(csp['default-src']).toEqual(["'none'"]);
    expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(csp['worker-src']).toEqual(["'self'"]);
  });

  it('los estilos que la app crea al vuelo son la única excepción a los hashes de Tauri', () => {
    expect(app.security.dangerousDisableAssetCspModification).toEqual(['style-src']);
    expect(csp['style-src']).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it('la ventana solo puede pedir la versión', () => {
    expect(capability.permissions).toEqual(['allow-shell-version']);
    expect(capability).not.toHaveProperty('remote');
  });
});
