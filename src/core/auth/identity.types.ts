/**
 * Quién comprueba la identidad de la persona con Google. Cada plataforma trae
 * su implementación (ADR 0002 de companion-api); la sesión solo conoce esto.
 */
export interface IdentityProvider {
  /** Abre el inicio de sesión de Google y devuelve el token de identidad de Firebase. */
  signIn(): Promise<string>;
  /** Cierra la sesión de Google en este equipo. */
  signOut(): Promise<void>;
  /**
   * Deja de esperar a la persona; `signIn` termina como cancelado. Solo donde la app no
   * puede saber que se fue: en el escritorio, Google se abre en otro programa.
   */
  cancel?(): Promise<void>;
}

/** La persona cerró la ventana de Google sin elegir cuenta. No es un error que mostrar. */
export class SignInCancelledError extends Error {
  constructor() {
    super('sign-in-cancelled');
    this.name = 'SignInCancelledError';
  }
}

/** El inicio de sesión con Google todavía no está disponible en esta plataforma. */
export class SignInUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignInUnavailableError';
  }
}
