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

/** Un archivo elegido en el equipo, listo para subirse: una imagen o una hoja de cálculo. */
export interface LocalFile {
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

/** El formulario con el que se sube un archivo, en el campo `file`, con sus datos extra. */
export function fileForm(local: LocalFile, extra: Record<string, string> = {}): FormData {
  const form = new FormData();
  if (local.file) {
    form.append('file', local.file, local.name);
  } else {
    // React Native sube el archivo a partir de su ubicación en el equipo.
    const nativeFile = { uri: local.uri, name: local.name, type: local.mimeType };
    form.append('file', nativeFile as unknown as Blob);
  }
  for (const [name, value] of Object.entries(extra)) {
    form.append(name, value);
  }
  return form;
}

/** Sube una imagen y entrega su registro; `url` es lo que se guarda en el recurso. */
export function useUploadImage() {
  const api = useApi();
  return useMutation({
    mutationFn: (image: LocalFile) => api.upload<StoredFile>('/files/', fileForm(image)),
  });
}
