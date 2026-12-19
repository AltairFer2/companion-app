import type { CommonPowerSyncDatabase, Schema } from '@powersync/common';

/** Abre la base local del dispositivo. Cada plataforma usa su motor de SQLite. */
export type OpenDatabase = (schema: Schema, dbFilename: string) => CommonPowerSyncDatabase;
