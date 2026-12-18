import type { ChangeEvent } from 'react';
import { useRef } from 'react';

import { Button } from '../actions/Button';

import type { FileButtonProps } from './FileButton.types';

/**
 * Botón que abre el selector de archivos del navegador con un `<input
 * type="file">` oculto y entrega el archivo elegido; la versión de Android
 * vive en `FileButton.tsx`. No sube nada por su cuenta.
 */
export function FileButton({ accept, onPick, onError: _onError, ...buttonProps }: FileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Sin esto, volver a elegir el mismo archivo no dispararía el evento.
    event.target.value = '';
    if (!file) {
      return;
    }
    onPick({ uri: file.name, name: file.name, mimeType: file.type, size: file.size, file });
  };

  return (
    <>
      <Button {...buttonProps} onPress={() => inputRef.current?.click()} />
      {/* Oculto y fuera del orden de tabulación: se abre con el botón. */}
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
