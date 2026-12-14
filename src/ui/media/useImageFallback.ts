import { useCallback, useState } from 'react';

/**
 * Decide si se muestra la imagen de una dirección o su respaldo. Si la imagen
 * no carga (dirección vencida, sin conexión), se pasa al respaldo en lugar de
 * dejar un hueco roto; al cambiar la dirección se vuelve a intentar.
 */
export function useImageFallback(imageUrl: string | null | undefined) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const handleError = useCallback(() => setFailedUrl(imageUrl ?? null), [imageUrl]);

  return {
    showImage: Boolean(imageUrl) && failedUrl !== imageUrl,
    handleError,
  };
}
