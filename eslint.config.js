const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const SOURCE_FILES = '{ts,tsx,js,jsx}';

const NO_CLASS_NAME = {
  selector: 'JSXAttribute[name.name=/^(className|\\w+ClassName)$/]',
  message:
    'Las clases de Tailwind se escriben solo dentro de src/ui. Usa un componente de @/ui y sus propiedades.',
};

// Todo lo que no sea reexportar desde otro archivo: `export { X as default } from '...'`.
const ONLY_REEXPORTS = {
  selector: 'Program > :not(ExportNamedDeclaration[source], ExportAllDeclaration)',
  message:
    'Los archivos de app/ solo reexportan pantallas: `export { Pantalla as default } from "@/...";`. La lógica vive en src/.',
};

// `@tauri-apps/*` y las variables que Tauri pone en la ventana.
const NO_DIRECT_TAURI = [
  ':matches(ImportDeclaration, ImportExpression, ExportNamedDeclaration, ExportAllDeclaration)[source.value=/^@tauri-apps/]',
  'CallExpression[callee.name="require"][arguments.0.value=/^@tauri-apps/]',
  'Identifier[name=/^(isTauri|__TAURI\\w*)$/]',
  'Literal[value=/^(isTauri|__TAURI\\w*)$/]',
].map((selector) => ({
  selector,
  message: 'Al escritorio se llega solo por el puente: usa `getDesktop()` de @/core/desktop.',
}));

module.exports = defineConfig([
  globalIgnores([
    'dist/*',
    'desktop/dist/*',
    '.expo/*',
    'coverage/*',
    'node_modules/*',
    'desktop/src-tauri/target/*',
    // Generado desde el OpenAPI de companion-api: no se edita ni se revisa a mano.
    'src/core/api/schema.ts',
    // Workers de PowerSync que copia `npm run sync:assets`: no son código del proyecto.
    'public/@powersync/*',
    // Proyecto nativo que genera `expo prebuild`.
    'android/*',
  ]),
  expoConfig,
  {
    // Los corre Node al compilar el escritorio: no van en la app.
    files: ['desktop/scripts/*.js'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
  {
    // Ningún texto visible se escribe a mano en un componente: sale de `t('clave')`.
    files: [`src/**/*.${SOURCE_FILES}`],
    ignores: ['**/*.test.*'],
    rules: {
      'react/jsx-no-literals': ['error', { noStrings: true, ignoreProps: true }],
    },
  },
  {
    // Las clases de Tailwind viven solo en el sistema de diseño.
    files: [`src/**/*.${SOURCE_FILES}`],
    ignores: ['src/ui/**'],
    rules: {
      'no-restricted-syntax': ['error', NO_CLASS_NAME, ...NO_DIRECT_TAURI],
    },
  },
  {
    files: [`src/ui/**/*.${SOURCE_FILES}`],
    rules: {
      'no-restricted-syntax': ['error', ...NO_DIRECT_TAURI],
    },
  },
  {
    // El puente es el único lugar que habla con Tauri.
    files: [`src/core/desktop/**/*.${SOURCE_FILES}`],
    rules: {
      'no-restricted-syntax': ['error', NO_CLASS_NAME],
    },
  },
  {
    // Los módulos configuran, no dibujan: todo lo visual sale de `@/ui`.
    files: [`src/modules/**/*.${SOURCE_FILES}`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              message: 'Los módulos no usan primitivas de React Native: importa de @/ui.',
            },
            {
              name: 'react-native-web',
              message: 'Los módulos no usan primitivas de React Native Web: importa de @/ui.',
            },
            {
              name: 'nativewind',
              message: 'Los módulos no escriben estilos: importa de @/ui.',
            },
          ],
          patterns: [
            {
              group: ['react-native/*', 'react-native-web/*', 'nativewind/*'],
              message: 'Los módulos no usan primitivas ni estilos propios: importa de @/ui.',
            },
          ],
        },
      ],
    },
  },
  {
    // Rutas delgadas: `app/` solo conecta una ruta con su pantalla.
    files: [`app/**/*.${SOURCE_FILES}`],
    rules: {
      'no-restricted-syntax': ['error', ONLY_REEXPORTS, NO_CLASS_NAME, ...NO_DIRECT_TAURI],
    },
  },
]);
