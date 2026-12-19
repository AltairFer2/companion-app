// La implementación real necesita medidas nativas; el mock oficial entrega
// márgenes en cero y deja que los componentes se rendericen sin proveedor.
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

// El almacén de llaves de Android no existe en las pruebas: se simula en memoria.
jest.mock('expo-secure-store', () => {
  const values = new Map<string, string>();
  return {
    getItemAsync: jest.fn((key: string) => Promise.resolve(values.get(key) ?? null)),
    setItemAsync: jest.fn((key: string, value: string) => {
      values.set(key, value);
      return Promise.resolve();
    }),
    deleteItemAsync: jest.fn((key: string) => {
      values.delete(key);
      return Promise.resolve();
    }),
  };
});

// SQLite nativo (op-sqlite) no existe en las pruebas. Una prueba que necesite
// la base local le pasa la suya a <SyncProvider open={...}>.
jest.mock('./src/core/sync/database', () => ({
  openDatabase: () => {
    throw new Error('La base local no existe en las pruebas: pasa `open` a SyncProvider.');
  },
}));
