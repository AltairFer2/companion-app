/**
 * Compila la app de escritorio: primero la web, en `desktop/dist`, y luego el
 * programa que la lleva dentro. Se corre con `npm run desktop:build`.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const { apiAccess } = require('./apiAccess');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const WEB_OUTPUT = 'desktop/dist';

function run(script, args, cwd) {
  const file = path.join(PROJECT_ROOT, 'node_modules', script);
  execFileSync(process.execPath, [file, ...args], { cwd, stdio: 'inherit' });
}

const access = JSON.stringify(apiAccess(process.env.EXPO_PUBLIC_API_URL));

// `--clear`: Metro guarda en su caché las variables del entorno anterior.
run(
  'expo/bin/cli',
  ['export', '--platform', 'web', '--output-dir', WEB_OUTPUT, '--clear'],
  PROJECT_ROOT,
);
// Los argumentos propios llegan a Tauri: `npm run desktop:build -- --debug`. Se corre
// en `desktop/` para que rustup use la versión de `rust-toolchain.toml`.
run(
  '@tauri-apps/cli/tauri.js',
  ['build', '--no-bundle', '--config', access, ...process.argv.slice(2)],
  path.join(PROJECT_ROOT, 'desktop'),
);
