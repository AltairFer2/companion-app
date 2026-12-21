import type { CatalogRow } from '@/core/api';

/**
 * Copia en el dispositivo de las unidades de medida, que son públicas e iguales
 * para todos los negocios del entorno. Sirve para nombrarlas y ofrecerlas al
 * abrir la app sin conexión. Guardar o leer la copia nunca falla hacia afuera:
 * sin copia, la app sigue con lo que entregue la API.
 */
export interface UnitStorage {
  /** Las unidades guardadas, o `null` si todavía no hay copia o no se puede leer. */
  read(): Promise<CatalogRow[] | null>;
  /** Reemplaza la copia con las unidades que acaba de entregar la API. */
  write(units: readonly CatalogRow[]): Promise<void>;
}

/** Llave de la copia. Lleva el entorno para no mezclar las unidades de `dev` con las de `test`. */
export function unitsKey(env: string): string {
  return `companion_${env}_units`;
}

function isCatalogRow(value: unknown): value is CatalogRow {
  const row = value as Partial<CatalogRow> | null;
  return (
    typeof row === 'object' &&
    row !== null &&
    typeof row.id === 'number' &&
    typeof row.key === 'string' &&
    typeof row.name === 'string'
  );
}

/** La copia guardada, solo si es una lista de filas de catálogo. Cualquier otra cosa cuenta como sin copia. */
export function parseUnits(raw: string | null): CatalogRow[] | null {
  if (!raw) {
    return null;
  }
  try {
    const units: unknown = JSON.parse(raw);
    return Array.isArray(units) && units.every(isCatalogRow) ? units : null;
  } catch {
    return null;
  }
}
