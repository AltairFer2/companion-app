import { getDocumentAsync } from 'expo-document-picker';

import { t } from '@/core/i18n';

import { Button } from '../actions/Button';

import type { FileButtonProps } from './FileButton.types';

const UNKNOWN_MIME_TYPE = 'application/octet-stream';

/** En Android el selector filtra por tipo MIME: las extensiones no le sirven. */
function mimeTypesOf(accept: readonly string[]): string[] {
  return accept.filter((type) => type.includes('/'));
}

/**
 * Botón que abre el selector de documentos del sistema y entrega el archivo
 * elegido. En Android usa `expo-document-picker`; la versión de web vive en
 * `FileButton.web.tsx`. No sube nada por su cuenta.
 */
export function FileButton({ accept, onPick, onError, ...buttonProps }: FileButtonProps) {
  const choose = async () => {
    try {
      const result = await getDocumentAsync({
        type: mimeTypesOf(accept),
        multiple: false,
        // Copiarlo a la caché deja leerlo después aunque venga de otra app.
        copyToCacheDirectory: true,
      });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) {
        return;
      }
      onPick({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType ?? UNKNOWN_MIME_TYPE,
        size: asset.size ?? 0,
      });
    } catch {
      onError?.(t('fileButton.pickFailed'));
    }
  };

  return <Button {...buttonProps} onPress={() => void choose()} />;
}
