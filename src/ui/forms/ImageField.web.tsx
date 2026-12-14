import type { ChangeEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

import type { ImageFieldProps } from './ImageField.types';
import { ImageFieldFrame } from './ImageFieldFrame';
import { DEFAULT_IMAGE_ACCEPT, DEFAULT_MAX_IMAGE_BYTES, validateImage } from './imageFile';
import { useImagePreview } from './useImagePreview';

/**
 * Campo para elegir una imagen. En web abre el selector de archivos del
 * navegador con un `<input type="file">` oculto; la versión de Android vive en
 * `ImageField.tsx`. Valida tipo y tamaño antes de entregar la imagen y no sube
 * nada por su cuenta.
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
  const inputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const { previewUrl, showPicked, clearPicked } = useImagePreview(value);

  // Una URL de objeto retiene el archivo en memoria hasta que se libera.
  const releaseObjectUrl = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };
  useEffect(() => releaseObjectUrl, []);

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Sin esto, volver a elegir el mismo archivo no dispararía el evento.
    event.target.value = '';
    if (!file) {
      return;
    }
    const validationError = validateImage(
      { mimeType: file.type, size: file.size },
      { accept, maxBytes },
    );
    setLocalError(validationError);
    if (validationError) {
      return;
    }
    releaseObjectUrl();
    const uri = URL.createObjectURL(file);
    objectUrlRef.current = uri;
    showPicked(uri);
    onPick({ uri, name: file.name, mimeType: file.type, size: file.size, file });
  };

  const handleRemove = onRemove
    ? () => {
        clearPicked();
        setLocalError(null);
        onRemove();
      }
    : undefined;

  return (
    <>
      <ImageFieldFrame
        {...fieldProps}
        accept={accept}
        error={localError ?? error}
        maxBytes={maxBytes}
        onChoose={() => inputRef.current?.click()}
        onRemove={handleRemove}
        previewUrl={previewUrl}
        shape={shape}
        uploading={uploading}
      />
      {/* Oculto y fuera del orden de tabulación: se abre con el botón del campo. */}
      <input
        accept={accept.join(',')}
        aria-hidden
        hidden
        onChange={handleFile}
        ref={inputRef}
        tabIndex={-1}
        type="file"
      />
    </>
  );
}
