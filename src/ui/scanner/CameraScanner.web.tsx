import type { CameraScannerProps } from './CameraScanner.types';

/** En web y escritorio no se lee con la cámara: se usa un lector conectado como teclado. */
export const CAMERA_SCANNER_SUPPORTED = false;

export function CameraScanner(_props: CameraScannerProps) {
  return null;
}
