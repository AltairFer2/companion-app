import type { PaperWidth, SecretStore } from '@/core/desktop';

/** La impresora de tickets de este equipo. */
export interface PrinterSettings {
  /** Su nombre en Windows, o `null` si no se ha elegido: entonces no se imprime. */
  printer: string | null;
  width: PaperWidth;
  /** Si el ticket sale solo al cobrar. */
  autoPrint: boolean;
}

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  printer: null,
  width: 80,
  autoPrint: true,
};

/** Llave de la configuración. Lleva el entorno para no mezclar la de `dev` con la de `test`. */
export function printerSettingsKey(env: string): string {
  return `companion_${env}_printer`;
}

function parse(stored: string): PrinterSettings {
  const saved = (JSON.parse(stored) ?? {}) as Partial<Record<keyof PrinterSettings, unknown>>;
  return {
    printer: typeof saved.printer === 'string' && saved.printer ? saved.printer : null,
    width: saved.width === 58 ? 58 : DEFAULT_PRINTER_SETTINGS.width,
    autoPrint:
      typeof saved.autoPrint === 'boolean' ? saved.autoPrint : DEFAULT_PRINTER_SETTINGS.autoPrint,
  };
}

/**
 * Lo que recuerda el equipo. No es un secreto, pero va en el almacén del escritorio
 * porque ahí no lo borra WebView2 si falta disco. Si no se puede leer, vale lo de
 * fábrica: sin impresora.
 */
export async function readPrinterSettings(
  store: SecretStore,
  env: string,
): Promise<PrinterSettings> {
  try {
    const stored = await store.getItemAsync(printerSettingsKey(env));
    return stored ? parse(stored) : DEFAULT_PRINTER_SETTINGS;
  } catch {
    return DEFAULT_PRINTER_SETTINGS;
  }
}

export function writePrinterSettings(
  store: SecretStore,
  env: string,
  settings: PrinterSettings,
): Promise<void> {
  return store.setItemAsync(printerSettingsKey(env), JSON.stringify(settings));
}
