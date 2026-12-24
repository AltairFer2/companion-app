import type { Dispatch, ReactNode } from 'react';
import { createContext, useContext, useMemo, useReducer, useState } from 'react';

import { useSessionSummary } from '@/core/auth';
import type { ListView } from '@/resources';
import { INITIAL_LIST_VIEW } from '@/resources';

import type { CartAction, CartLine } from './cart';
import { cartReducer, EMPTY_CART } from './cart';

/** La venta en curso y lo que se estaba viendo del catálogo al prepararla. */
export interface CurrentSale {
  lines: readonly CartLine[];
  dispatch: Dispatch<CartAction>;
  customerId: string | null;
  setCustomerId: (customerId: string | null) => void;
  view: ListView;
  setView: (view: ListView) => void;
  /** Si la ventana de cobro está abierta. */
  charging: boolean;
  setCharging: (charging: boolean) => void;
}

const SaleContext = createContext<CurrentSale | null>(null);

function SaleState({ children }: { children: ReactNode }) {
  const [lines, dispatch] = useReducer(cartReducer, EMPTY_CART);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [view, setView] = useState(INITIAL_LIST_VIEW);
  const [charging, setCharging] = useState(false);
  const sale = useMemo(
    () => ({
      lines,
      dispatch,
      customerId,
      setCustomerId,
      view,
      setView,
      charging,
      setCharging,
    }),
    [lines, customerId, view, charging],
  );
  return <SaleContext.Provider value={sale}>{children}</SaleContext.Provider>;
}

/**
 * Guarda la venta en curso por encima de las pantallas: consultar o editar un
 * producto no la pierde. Vive solo en memoria; cerrar la app la vacía. El cobro
 * abierto es de esa misma venta: al cambiar de persona o de negocio empieza de
 * cero con ella. La venta ya cobrada no vive aquí: queda en la base del dispositivo.
 */
export function SaleProvider({ children }: { children: ReactNode }) {
  const session = useSessionSummary();
  // Cada persona en cada negocio tiene la suya: al cambiar, empieza vacía.
  const owner = session ? `${session.business.id}/${session.user.id}` : '';
  return <SaleState key={owner}>{children}</SaleState>;
}

export function useCurrentSale(): CurrentSale {
  const sale = useContext(SaleContext);
  if (!sale) {
    throw new Error('useCurrentSale se usa dentro de SaleProvider.');
  }
  return sale;
}
