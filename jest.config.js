/** @type {import('jest').Config} */
module.exports = {
  // iOS queda fuera del alcance: las pruebas corren con la plataforma Android.
  preset: 'jest-expo/android',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  // Reanimated trae versiones para Jest de sus módulos nativos: sin su
  // resolutor, las animaciones de `src/ui` no cargan en las pruebas.
  resolver: 'react-native-reanimated/jest/resolver',
  moduleNameMapper: {
    '\\.css$': '<rootDir>/tests/mocks/style.js',
  },
  // Como el preset de Expo, más PowerSync, que se publica como módulos ES.
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|@powersync))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/.expo/'],
  // La primera prueba de cada archivo paga la transformación de React Native
  // cuando no hay caché (como en CI): los 5 s por omisión no le alcanzan.
  testTimeout: 30_000,
};
