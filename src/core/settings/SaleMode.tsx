import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { getConfig } from '@/core/config';

import { createSaleModeStorage } from './saleModeStorage';
import type { SaleMode, SaleModeStorage } from './saleModeStorage.types';
import { DEFAULT_SALE_MODE } from './saleModeStorage.types';

export interface SaleModeState {
  mode: SaleMode;
  /** Si ya se leyó lo que el equipo recordaba. Hasta entonces `mode` es la de fábrica. */
  ready: boolean;
  /** Cambia la forma de vender y la deja recordada en este equipo. */
  setMode: (mode: SaleMode) => void;
}

const SaleModeContext = createContext<SaleModeState | null>(null);

export interface SaleModeProviderProps {
  children: ReactNode;
  /** Las pruebas pasan su almacén; la app usa el de su plataforma y su entorno. */
  storage?: SaleModeStorage;
}

/**
 * La forma de vender de este equipo, por encima de las pantallas. Es solo
 * presentación: lo que se puede hacer lo siguen decidiendo los permisos.
 */
export function SaleModeProvider({ children, storage }: SaleModeProviderProps) {
  const saved = useMemo(() => storage ?? createSaleModeStorage(getConfig().env), [storage]);
  const [state, setState] = useState({ mode: DEFAULT_SALE_MODE, ready: false });

  useEffect(() => {
    let current = true;
    void saved.read().then((remembered) => {
      if (current) {
        // Lo que la persona eligió mientras se leía gana sobre lo recordado.
        setState((now) =>
          now.ready ? now : { mode: remembered ?? DEFAULT_SALE_MODE, ready: true },
        );
      }
    });
    return () => {
      current = false;
    };
  }, [saved]);

  const setMode = useCallback(
    (mode: SaleMode) => {
      setState({ mode, ready: true });
      void saved.write(mode);
    },
    [saved],
  );

  const value = useMemo(() => ({ ...state, setMode }), [state, setMode]);
  return <SaleModeContext.Provider value={value}>{children}</SaleModeContext.Provider>;
}

export function useSaleMode(): SaleModeState {
  const state = useContext(SaleModeContext);
  if (!state) {
    throw new Error('useSaleMode se usa dentro de SaleModeProvider.');
  }
  return state;
}
