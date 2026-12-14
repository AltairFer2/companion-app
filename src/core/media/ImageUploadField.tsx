import { errorMessage } from '@/core/api';
import type { FieldProps, ImageFieldShape } from '@/ui';
import { ImageField } from '@/ui';

import { useMediaUrl, useUploadImage } from './media';

export interface ImageUploadFieldProps extends FieldProps {
  /** Ruta de la imagen guardada en la API, o `null` si no hay. */
  value: string | null;
  /** Recibe la ruta de la imagen recién subida, o `null` al quitarla. */
  onChange: (path: string | null) => void;
  shape?: ImageFieldShape;
}

/**
 * Campo de imagen conectado a la API: al elegir una imagen la sube y entrega
 * su ruta, que es lo que se guarda en el producto, el perfil o el negocio.
 */
export function ImageUploadField({
  value,
  onChange,
  error,
  disabled = false,
  ...field
}: ImageUploadFieldProps) {
  const upload = useUploadImage();
  const mediaUrl = useMediaUrl();
  return (
    <ImageField
      {...field}
      disabled={disabled}
      error={upload.isError ? errorMessage(upload.error) : error}
      onPick={(image) => upload.mutate(image, { onSuccess: (stored) => onChange(stored.url) })}
      onRemove={value ? () => onChange(null) : undefined}
      uploading={upload.isPending}
      value={mediaUrl(value)}
    />
  );
}
