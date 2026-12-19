import { PowerSyncDatabase } from '@powersync/react-native';

import type { OpenDatabase } from './database.types';

/** Android: SQLite nativo con op-sqlite. Necesita una compilación propia, no Expo Go. */
export const openDatabase: OpenDatabase = (schema, dbFilename) =>
  new PowerSyncDatabase({ schema, database: { dbFilename } });
