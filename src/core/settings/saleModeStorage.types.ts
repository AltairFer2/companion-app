/**
 * Cómo se prepara y se cobra una venta en este equipo. La completa es la de
 * fábrica; la rápida deja la misma venta, con los mismos datos y permisos, en
 * menos toques.
 */
export type SaleMode = 'full' | 'quick';

export const DEFAULT_SALE_MODE: SaleMode = 'full';

export function isSaleMode(value: unknown): value is SaleMode {
  return value === 'full' || value === 'quick';
}

/**
 * Dónde recuerda el equipo la forma de vender. Es una preferencia de pantalla
 * del equipo, no de la cuenta ni del negocio: aquí nunca se guardan tokens ni
 * datos de la sesión. Leerla o guardarla nunca falla hacia afuera: sin ella,
 * la app vende de la forma completa.
 */
export interface SaleModeStorage {
  /** La forma de vender recordada, o `null` si no hay ninguna o no se puede leer. */
  read(): Promise<SaleMode | null>;
  write(mode: SaleMode): Promise<void>;
}

/** Llave de la preferencia. Lleva el entorno para no mezclar la de `dev` con la de `test`. */
export function saleModeKey(env: string): string {
  return `companion_${env}_sale_mode`;
}
