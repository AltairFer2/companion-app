import type { DesktopBridge } from './bridge.types';

/** Android no es el escritorio. La versión que sí lo busca es `bridge.web.ts`. */
export function getDesktop(): DesktopBridge | null {
  return null;
}
