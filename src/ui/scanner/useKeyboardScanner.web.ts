import { useEffect, useRef } from 'react';

import { createKeyboardScan } from './keyboardScan';

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function isEditable(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  return Boolean(
    element && (element.isContentEditable || EDITABLE_TAGS.has(element.tagName ?? '')),
  );
}

/**
 * Escucha un lector de códigos conectado como teclado mientras la pantalla que
 * lo usa esté abierta. Lo que se escribe en un campo no se toma como lectura.
 */
export function useKeyboardScanner(onScan: (code: string) => void, enabled: boolean = true) {
  const latest = useRef(onScan);
  useEffect(() => {
    latest.current = onScan;
  });

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const scan = createKeyboardScan((code) => latest.current(code));
    const onKeyDown = (event: KeyboardEvent) => {
      const closedScan = scan.handle({
        key: event.key,
        time: event.timeStamp,
        editable: isEditable(event.target),
        modified: event.ctrlKey || event.altKey || event.metaKey,
      });
      if (closedScan) {
        // El Enter del lector no debe oprimir el botón que tenga el foco.
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // En la fase de captura: antes de que la tecla llegue al control con foco.
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [enabled]);
}
