import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';

export interface Entry {
  /** Si la persona ya llegó a su primera pantalla desde que abrió la app o inició sesión. */
  entered: boolean;
  markEntered: () => void;
}

const EntryContext = createContext<Entry | null>(null);

/**
 * Recuerda, mientras dura la sesión en pantalla, que la app ya abrió. A dónde
 * se entra se decide una sola vez: después, Inicio es Inicio aunque la persona
 * regrese a él. Va en el marco de las pantallas con sesión, que se desmonta al
 * cerrarla: quien entra después vuelve a empezar.
 */
export function EntryProvider({ children }: { children: ReactNode }) {
  const [entered, setEntered] = useState(false);
  const markEntered = useCallback(() => setEntered(true), []);
  const entry = useMemo(() => ({ entered, markEntered }), [entered, markEntered]);
  return <EntryContext.Provider value={entry}>{children}</EntryContext.Provider>;
}

export function useEntry(): Entry {
  const entry = useContext(EntryContext);
  if (!entry) {
    throw new Error('useEntry se usa dentro de EntryProvider.');
  }
  return entry;
}
