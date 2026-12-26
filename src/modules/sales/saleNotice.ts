import { useCallback } from 'react';

import type { ToastOptions } from '@/ui';
import { useToast } from '@/ui';

/**
 * Los avisos breves de la venta salen arriba. Abajo taparían la barra del
 * carrito, que en una pantalla angosta es donde se abre el carrito y se cobra.
 */
export function useSaleNotice(): (notice: Omit<ToastOptions, 'placement'>) => void {
  const { showToast } = useToast();
  return useCallback((notice) => showToast({ ...notice, placement: 'top' }), [showToast]);
}
