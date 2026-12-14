import { launchImageLibraryAsync } from 'expo-image-picker';
import { useState } from 'react';

import { t } from '@/core/i18n';

import type { ImageFieldProps } from './ImageField.types';
import { ImageFieldFrame } from './ImageFieldFrame';
import type { PickedImage } from './imageFile';
import {
  DEFAULT_IMAGE_ACCEPT,
  DEFAULT_MAX_IMAGE_BYTES,
  mimeTypeFromName,
  validateImage,
} from './imageFile';
import { useImagePreview } from './useImagePreview';

/** Sin recomprimir: la imagen se entrega tal como está en el teléfono. */
const ORIGINAL_QUALITY = 1;
const UNKNOWN_MIME_TYPE = 'application/octet-stream';

/** Nombre del archivo a partir de su ruta, cuando el selector no lo informa. */
function fileNameFromUri(uri: string): string {
  return uri.split('/').pop() ?? uri;
}

/**
 * Campo para elegir una imagen. En Android abre el selector de fotos del
 * sistema con `expo-image-picker` (no pide permisos: el sistema solo entrega
 * la foto elegida); la versión de web vive en `ImageField.web.tsx`. Valida
 * tipo y tamaño antes de entregar la imagen y no sube nada por su cuenta.
 */
export function ImageField({
  value,
  onPick,
  onRemove,
  shape = 'square',
  uploading = false,
  maxBytes = DEFAULT_MAX_IMAGE_BYTES,
  accept = DEFAULT_IMAGE_ACCEPT,
  error,
  ...fieldProps
}: ImageFieldProps) {
  const [localError, setLocalError] = useState<string | null>(null);
  const { previewUrl, showPicked, clearPicked } = useImagePreview(value);

  const choose = async () => {
    let image: PickedImage;
    try {
      const result = await launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: ORIGINAL_QUALITY,
      });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) {
        return;
      }
      const name = asset.fileName ?? fileNameFromUri(asset.uri);
      image = {
        uri: asset.uri,
        name,
        mimeType: asset.mimeType ?? mimeTypeFromName(name) ?? UNKNOWN_MIME_TYPE,
        // Si el sistema no informa el tamaño, la validación del servidor decide.
        size: asset.fileSize ?? 0,
      };
    } catch {
      // El selector del sistema falló o no está disponible en este equipo.
      setLocalError(t('imageField.pickFailed'));
      return;
    }

    const validationError = validateImage(image, { accept, maxBytes });
    setLocalError(validationError);
    if (validationError) {
      return;
    }
    showPicked(image.uri);
    onPick(image);
  };

  const handleRemove = onRemove
    ? () => {
        clearPicked();
        setLocalError(null);
        onRemove();
      }
    : undefined;

  return (
    <ImageFieldFrame
      {...fieldProps}
      accept={accept}
      error={localError ?? error}
      maxBytes={maxBytes}
      onChoose={() => void choose()}
      onRemove={handleRemove}
      previewUrl={previewUrl}
      shape={shape}
      uploading={uploading}
    />
  );
}
