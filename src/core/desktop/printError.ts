/** Los errores de `desktop/src-tauri/src/printing.rs`. */
const CODES = [
  'printer_required',
  'printer_not_found',
  'printer_not_ready',
  'queue_failed',
  'invalid_ticket',
] as const;

/** `unknown` es cualquier otra falla, como un comando que no está permitido. */
export type PrintErrorCode = (typeof CODES)[number] | 'unknown';

/** Por qué no se imprimió o no se abrió el cajón. */
export class PrintError extends Error {
  constructor(
    readonly code: PrintErrorCode,
    /** Lo que dijo Windows, para diagnosticar. */
    readonly detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'PrintError';
  }
}

/** Convierte lo que devolvió Rust, `{ code, detail? }`, en un error con tipo. */
export function toPrintError(caught: unknown): PrintError {
  const { code, detail } = (caught ?? {}) as { code?: unknown; detail?: unknown };
  const known = CODES.find((candidate) => candidate === code);
  return known
    ? new PrintError(known, typeof detail === 'string' ? detail : '')
    : new PrintError('unknown', String(caught));
}
