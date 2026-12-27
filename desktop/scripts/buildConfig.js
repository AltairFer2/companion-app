const { app } = require('../src-tauri/tauri.conf.json');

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

/** El origen de una dirección del entorno, sin su ruta. */
function requiredOrigin(name, value) {
  if (!value) {
    throw new Error(`Falta ${name}: copia el .env.*.example de tu entorno.`);
  }
  const { origin, protocol } = new URL(value);
  if (!['http:', 'https:'].includes(protocol)) {
    throw new Error(`${name} debe empezar con http:// o https://, y es «${value}».`);
  }
  return origin;
}

/** A dónde va la app por la identidad: a Firebase y al canje de Google, o solo al emulador. */
function identityOrigins(emulatorUrl) {
  return emulatorUrl
    ? [requiredOrigin('EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL', emulatorUrl)]
    : ['https://identitytoolkit.googleapis.com', 'https://oauth2.googleapis.com'];
}

/**
 * Con la política de contenido, la ventana llega a la API (datos e imágenes), al
 * PowerSync y a la identidad (solo datos) de su entorno, y a ningún otro sitio.
 */
function contentPolicy(apiUrl, powerSyncUrl, emulatorUrl) {
  const api = requiredOrigin('EXPO_PUBLIC_API_URL', apiUrl);
  const powerSync = requiredOrigin('COMPANION_POWERSYNC_URL', powerSyncUrl);
  const { csp } = app.security;
  return {
    'connect-src': [...csp['connect-src'], api, powerSync, ...identityOrigins(emulatorUrl)],
    'img-src': [...csp['img-src'], api],
  };
}

/**
 * Lo que se suma a `tauri.conf.json` según el entorno. Sale de las mismas variables
 * que quedan dentro de la web, para que el programa y la app no puedan ser de
 * entornos distintos.
 */
function buildConfig({
  EXPO_PUBLIC_COMPANION_ENV: env,
  EXPO_PUBLIC_API_URL: apiUrl,
  COMPANION_POWERSYNC_URL: powerSyncUrl,
  EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: emulatorUrl,
}) {
  if (!Object.hasOwn(DESKTOP_ENVS, env)) {
    throw new Error(`EXPO_PUBLIC_COMPANION_ENV debe ser dev o test, y es «${env ?? ''}».`);
  }
  const identity = DESKTOP_ENVS[env];
  return {
    ...identity,
    app: {
      // Tauri no combina las listas: la ventana va completa.
      windows: app.windows.map((window) => ({ ...window, title: identity.productName })),
      security: { csp: contentPolicy(apiUrl, powerSyncUrl, emulatorUrl) },
    },
  };
}

module.exports = { DESKTOP_ENVS, buildConfig };
