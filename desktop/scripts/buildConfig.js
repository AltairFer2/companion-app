const { app } = require('../src-tauri/tauri.conf.json');

/** Lo que la app le pide a la API: sus datos y sus imágenes. */
const API_DIRECTIVES = ['connect-src', 'img-src'];

/**
 * Cada entorno es otro programa para Windows. De `identifier` salen las carpetas de
 * datos (`%LOCALAPPDATA%\<identifier>`, con lo que guarda la ventana, y
 * `%APPDATA%\<identifier>`): cambiarlo deja atrás la base local y su cola sin subir.
 */
const DESKTOP_ENVS = {
  dev: {
    identifier: 'com.mitsu.companion.desktop.dev',
    productName: 'Companion Mitsu Dev',
    mainBinaryName: 'companion-mitsu-dev',
  },
  test: {
    identifier: 'com.mitsu.companion.desktop.test',
    productName: 'Companion Mitsu Test',
    mainBinaryName: 'companion-mitsu-test',
  },
};

/** Con la política de contenido, la ventana llega a la API del entorno y a ningún otro sitio. */
function contentPolicy(apiUrl) {
  if (!apiUrl) {
    throw new Error('Falta EXPO_PUBLIC_API_URL: copia el .env.*.example de tu entorno.');
  }
  const { origin } = new URL(apiUrl);
  const { csp } = app.security;
  return Object.fromEntries(API_DIRECTIVES.map((name) => [name, [...csp[name], origin]]));
}

/**
 * Lo que se suma a `tauri.conf.json` según el entorno. Sale de las mismas variables
 * que quedan dentro de la web, para que el programa y la app no puedan ser de
 * entornos distintos.
 */
function buildConfig({ EXPO_PUBLIC_COMPANION_ENV: env, EXPO_PUBLIC_API_URL: apiUrl }) {
  if (!Object.hasOwn(DESKTOP_ENVS, env)) {
    throw new Error(`EXPO_PUBLIC_COMPANION_ENV debe ser dev o test, y es «${env ?? ''}».`);
  }
  const identity = DESKTOP_ENVS[env];
  return {
    ...identity,
    app: {
      // Tauri no combina las listas: la ventana va completa.
      windows: app.windows.map((window) => ({ ...window, title: identity.productName })),
      security: { csp: contentPolicy(apiUrl) },
    },
  };
}

module.exports = { DESKTOP_ENVS, buildConfig };
