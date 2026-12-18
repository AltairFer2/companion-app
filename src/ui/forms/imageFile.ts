import { t } from '@/core/i18n';

/**
 * Archivo que la persona eligió en su equipo. El campo no sube nada: entrega
 * esto y quien lo usa decide qué hacer.
 */
export interface PickedFile {
  /**
   * Dirección local para mostrarla: en Android, la ruta del archivo; en web,
   * una URL de objeto que el campo libera al elegir otra imagen o al desmontarse.
   */
  uri: string;
  name: string;
  mimeType: string;
  /** Tamaño en bytes. 0 si el sistema no lo informó. */
  size: number;
  /** El archivo, listo para enviarse. Solo en web. */
  file?: Blob;
}

/** Una imagen es un archivo elegido más: se valida su tipo y su peso. */
export type PickedImage = PickedFile;

export const DEFAULT_IMAGE_ACCEPT: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];

const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const DEFAULT_MAX_IMAGE_MIB = 5;

export const DEFAULT_MAX_IMAGE_BYTES = DEFAULT_MAX_IMAGE_MIB * BYTES_PER_MIB;

const MIME_TYPE_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

/** «image/jpeg» → «JPEG». */
function formatName(mimeType: string): string {
  return (mimeType.split('/')[1] ?? mimeType).toUpperCase();
}

/** «PNG, JPEG, WEBP», para los mensajes. */
export function describeFormats(accept: readonly string[]): string {
  return accept.map(formatName).join(', ');
}

/** Tamaño legible: «800 KB», «2.5 MB». */
export function formatBytes(bytes: number): string {
  if (bytes < BYTES_PER_MIB) {
    return t('imageField.kilobytes', { size: Math.max(1, Math.round(bytes / BYTES_PER_KIB)) });
  }
  const megabytes = bytes / BYTES_PER_MIB;
  return t('imageField.megabytes', {
    size: Number.isInteger(megabytes) ? megabytes : megabytes.toFixed(1),
  });
}

/** Tipo de una imagen a partir de la extensión de su nombre, cuando el sistema no lo informa. */
export function mimeTypeFromName(name: string): string | undefined {
  const extension = name.split('.').pop()?.toLowerCase();
  return extension ? MIME_TYPE_BY_EXTENSION[extension] : undefined;
}

interface ImageLimits {
  accept: readonly string[];
  maxBytes: number;
}

/**
 * Revisa el tipo y el tamaño de una imagen antes de entregarla. Devuelve el
 * mensaje de error, o `null` si se acepta. Es una ayuda para la persona: el
 * servidor vuelve a validar lo que recibe.
 */
export function validateImage(
  image: Pick<PickedImage, 'mimeType' | 'size'>,
  { accept, maxBytes }: ImageLimits,
): string | null {
  if (!accept.includes(image.mimeType)) {
    return t('imageField.invalidType', { formats: describeFormats(accept) });
  }
  if (image.size > maxBytes) {
    return t('imageField.tooLarge', {
      size: formatBytes(image.size),
      max: formatBytes(maxBytes),
    });
  }
  return null;
}
