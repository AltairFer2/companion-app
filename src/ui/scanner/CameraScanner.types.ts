import type { NoticeTone } from '../feedback/toneStyles';

/** Lo que pasó con la última lectura: se muestra dentro de la ventana de la cámara. */
export interface ScanNotice {
  tone: NoticeTone;
  message: string;
}

export interface CameraScannerProps {
  visible: boolean;
  title: string;
  /**
   * Un código leído. Después de entregarlo la cámara deja de leer hasta que la
   * persona pide el siguiente: ni los cuadros repetidos ni el paso del tiempo
   * entregan otro.
   */
  onScan: (code: string) => void;
  onClose: () => void;
  notice?: ScanNotice | null;
  /** Línea bajo la cámara, como cuánto lleva el carrito. */
  caption?: string;
  testID?: string;
}
