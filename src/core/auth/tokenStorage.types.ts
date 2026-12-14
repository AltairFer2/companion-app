/**
 * Cómo viaja el token de renovación entre la app y la API.
 *
 * - `body`: va en el cuerpo de la petición y la app lo guarda (Android).
 * - `cookie`: va en una cookie `HttpOnly` que el código de la app nunca ve (navegador).
 */
export type SessionTransport = 'body' | 'cookie';

/**
 * Dónde se guarda la sesión entre una apertura de la app y la siguiente. El
 * token de acceso nunca se guarda: vive en memoria y dura minutos.
 */
export interface TokenStorage {
  readonly transport: SessionTransport;
  /** El token de renovación guardado. Con `cookie` siempre es `null`: lo tiene el navegador. */
  read(): Promise<string | null>;
  write(refreshToken: string): Promise<void>;
  clear(): Promise<void>;
  /**
   * Con `cookie`, la app no puede borrar la sesión por su cuenta: solo la API
   * retira la cookie. Si al salir no hubo red, queda pendiente y se termina de
   * cerrar la próxima vez que se abra la app.
   */
  isSignOutPending(): Promise<boolean>;
  setSignOutPending(pending: boolean): Promise<void>;
}

/** Llave única bajo la que se guarda el token. Lleva el entorno para no mezclar `dev` con `test`. */
export function storageKey(env: string): string {
  return `companion_${env}_refresh_token`;
}

/** Llave de la marca de cierre pendiente. No guarda ningún token ni dato de la sesión. */
export function signOutPendingKey(env: string): string {
  return `companion_${env}_sign_out_pending`;
}
