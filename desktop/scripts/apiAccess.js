const { app } = require('../src-tauri/tauri.conf.json');

/** Lo que la app le pide a la API: sus datos y sus imágenes. */
const API_DIRECTIVES = ['connect-src', 'img-src'];

/**
 * Lo que se suma a `tauri.conf.json` para que la política de contenido deje llegar
 * a la API del entorno, y a ningún otro sitio. La dirección cambia con cada
 * entorno: por eso no está escrita en ese archivo.
 */
function apiAccess(apiUrl) {
  if (!apiUrl) {
    throw new Error('Falta EXPO_PUBLIC_API_URL: copia .env.dev.example a .env.dev.');
  }
  const { origin } = new URL(apiUrl);
  const { csp } = app.security;
  const directives = API_DIRECTIVES.map((name) => [name, [...csp[name], origin]]);
  return { app: { security: { csp: Object.fromEntries(directives) } } };
}

module.exports = { apiAccess };
