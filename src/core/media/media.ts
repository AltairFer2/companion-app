/**
 * Imágenes que guarda la API: la de un producto, el logotipo del negocio y la
 * foto y la portada de cada persona.
 */
import { useMutation } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { StoredFile } from '@/core/api';
import { useApi } from '@/core/auth';

/** Única ruta bajo la que la API entrega imágenes. */
const MEDIA_PATH = '/api/v1/media/';

/** Una imagen elegida en el equipo, lista para subirse. */
export interface LocalImage {
  /** Dónde está en el equipo. En Android es lo que se envía. */
  uri: string;
  name: string;
  mimeType: string;
  /** En el navegador, el archivo tal cual lo entregó el selector. */
  file?: Blob;
}

/**
 * Dirección completa de una imagen guardada, o `null` si no hay.
 *
 * Solo se muestran imágenes de la API: cualquier otra dirección se descarta,
 * para que la app nunca cargue contenido de un sitio ajeno.
 */
export function mediaUrl(path: string | null | undefined, apiUrl: string): string | null {
  if (!path?.startsWith(MEDIA_PATH)) {
    return null;
  }
  return `${apiUrl}${path}`;
}

/** `mediaUrl` ya ligada a la API de la sesión, para las pantallas. */
export function useMediaUrl(): (path: string | null | undefined) => string | null {
  const { baseUrl } = useApi();
  return useCallback((path) => mediaUrl(path, baseUrl), [baseUrl]);
}

/** El formulario con el que se sube una imagen. */
export function imageForm(image: LocalImage): FormData {
  const form = new FormData();
  if (image.file) {
    form.append('file', image.file, image.name);
  } else {
    // React Native sube el archivo a partir de su ubicación en el equipo.
    const nativeFile = { uri: image.uri, name: image.name, type: image.mimeType };
    form.append('file', nativeFile as unknown as Blob);
  }
  return form;
}

/** Sube una imagen y entrega su registro; `url` es lo que se guarda en el recurso. */
export function useUploadImage() {
  const api = useApi();
  return useMutation({
    mutationFn: (image: LocalImage) => api.upload<StoredFile>('/files/', imageForm(image)),
  });
}
