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

// El selector de cuentas de Google es nativo y no existe en las pruebas. Las de
// `identity.test.ts` lo simulan con sus respuestas; aquí solo se evita que
// cargar la sesión busque el módulo nativo.
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(),
  },
  isCancelledResponse: jest.fn(),
  isErrorWithCode: jest.fn(),
  statusCodes: {},
}));

// SQLite nativo (op-sqlite) no existe en las pruebas. Una prueba que necesite
// la base local le pasa la suya a <SyncProvider open={...}>.
jest.mock('./src/core/sync/database', () => ({
  openDatabase: () => {
    throw new Error('La base local no existe en las pruebas: pasa `open` a SyncProvider.');
  },
}));

// La cámara es nativa y no existe en las pruebas. La vista es una caja a la
// que cada prueba le entrega cuadros con `onBarcodeScanned`; el permiso viene
// concedido y la prueba que necesite otro lo cambia. Nada de esto prueba la
// cámara real.
jest.mock('expo-camera', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const granted = { granted: true, status: 'granted', canAskAgain: true, expires: 'never' };
  return {
    CameraView: (props: object) => createElement(View, props),
    PermissionStatus: { GRANTED: 'granted', UNDETERMINED: 'undetermined', DENIED: 'denied' },
    useCameraPermissions: jest.fn(() => [granted, jest.fn(), jest.fn()]),
  };
});
