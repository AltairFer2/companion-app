/**
 * Lector de códigos conectado como teclado. Solo existe en web y escritorio
 * (`useKeyboardScanner.web.ts`); en Android se lee con la cámara y esto no hace nada.
 */
export function useKeyboardScanner(_onScan: (code: string) => void, _enabled: boolean = true) {
  // Sin lector de teclado en Android.
}
