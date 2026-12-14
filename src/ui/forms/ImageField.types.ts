import type { FieldProps } from './fieldProps';
import type { PickedImage } from './imageFile';

export type ImageFieldShape = 'square' | 'circle' | 'wide';

export interface ImageFieldProps extends FieldProps {
  /** Dirección de la imagen actual, para la vista previa. `null` si no hay. */
  value: string | null;
  /** Recibe la imagen elegida, ya validada. El campo no la sube. */
  onPick: (image: PickedImage) => void;
  /** Si se pasa, el campo ofrece quitar la imagen actual. */
  onRemove?: () => void;
  /** Forma de la vista previa: cuadrada (logotipo, producto), redonda (perfil) o ancha (portada). */
  shape?: ImageFieldShape;
  /** La imagen se está subiendo: muestra el avance y bloquea los botones. */
  uploading?: boolean;
  /** Tamaño máximo en bytes. Por omisión, 5 MB. */
  maxBytes?: number;
  /** Tipos de imagen aceptados. Por omisión, PNG, JPEG y WebP. */
  accept?: readonly string[];
}
