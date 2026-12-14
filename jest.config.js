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
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/.expo/'],
  // La primera prueba de cada archivo paga la transformación de React Native
  // cuando no hay caché (como en CI): los 5 s por omisión no le alcanzan.
  testTimeout: 30_000,
};
