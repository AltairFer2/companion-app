/**
 * Un lector de códigos conectado como teclado escribe el código de corrido y
 * termina con Enter. Aquí se distingue eso de una persona tecleando.
 */

/** Pausa máxima entre dos teclas del lector. Una persona escribe más despacio. */
export const SCAN_KEY_GAP_MS = 100;
/** Con menos caracteres no se toma como lectura: podría ser una tecla suelta y Enter. */
export const SCAN_MIN_LENGTH = 3;

const END_KEY = 'Enter';

export interface ScanKey {
  /** La tecla, como la entrega el navegador: `a`, `7`, `Enter`, `Shift`. */
  key: string;
  /** Momento de la tecla, en milisegundos. */
  time: number;
  /** El foco está en un campo donde se escribe: eso no es una lectura. */
  editable: boolean;
  /** Se oprimió con Ctrl, Alt o la tecla de sistema: es un atajo. */
  modified: boolean;
}

export interface KeyboardScan {
  /** Devuelve `true` si la tecla cerró una lectura y no debe llegar a nadie más. */
  handle: (key: ScanKey) => boolean;
}

export function createKeyboardScan(
  onScan: (code: string) => void,
  maxGapMs: number = SCAN_KEY_GAP_MS,
): KeyboardScan {
  let buffer = '';
  let lastTime = 0;

  return {
    handle({ key, time, editable, modified }) {
      if (editable || modified) {
        // Lo escrito en un campo, o un atajo, nunca es parte de un código.
        buffer = '';
        return false;
      }
      const inTime = buffer === '' || time - lastTime <= maxGapMs;
      if (key === END_KEY) {
        const code = buffer;
        buffer = '';
        if (!inTime || code.length < SCAN_MIN_LENGTH) {
          return false;
        }
        onScan(code);
        return true;
      }
      if (key.length !== 1) {
        // Mayúsculas y demás teclas sin carácter: el lector las usa y no cortan el código.
        return false;
      }
      buffer = inTime ? buffer + key : key;
      lastTime = time;
      return false;
    },
  };
}
