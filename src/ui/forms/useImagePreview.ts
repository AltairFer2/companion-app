import { useState } from 'react';

/**
 * Vista previa del campo de imagen. Muestra la imagen recién elegida aunque
 * quien usa el campo todavía la esté subiendo; cuando `value` cambia (terminó
 * de subir o se quitó), manda `value`.
 */
export function useImagePreview(value: string | null) {
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [valueAtPick, setValueAtPick] = useState(value);

  if (value !== valueAtPick) {
    setValueAtPick(value);
    setPickedUri(null);
  }

  return {
    previewUrl: pickedUri ?? value,
    showPicked: setPickedUri,
    clearPicked: () => setPickedUri(null),
  };
}
