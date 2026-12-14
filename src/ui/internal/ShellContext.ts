import { createContext } from 'react';

/**
 * Vale `true` debajo de `AppShell`, que ya reserva los márgenes seguros del
 * dispositivo. `Screen` lo consulta para no reservarlos dos veces.
 */
export const InsideShellContext = createContext(false);
