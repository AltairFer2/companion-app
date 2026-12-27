import type { Schemas, SessionSummary } from '@/core/api';
import { t } from '@/core/i18n';

/**
 * Cómo viaja el token de renovación entre la app y la API.
 *
 * - `body`: va en el cuerpo de la petición y la app lo guarda (Android y escritorio).
 * - `cookie`: va en una cookie `HttpOnly` que el código de la app nunca ve (navegador).
 */
export type SessionTransport = 'body' | 'cookie';

/** La sesión guardada en el equipo: el token de renovación y, si lo hay, el resumen de esa misma sesión. */
export interface SavedSession {
  refreshToken: string;
  /**
   * El resumen con que se abre la app sin conexión. Es `null` si la sesión se
   * guardó antes de la 5.6, con el token solo: se completa al renovarla con la API.
   */
  summary: SessionSummary | null;
}

/** Con qué se enroló este equipo como dispositivo de un negocio. */
export interface SavedDevice {
  deviceId: string;
  /** La entrega la API una sola vez, al enrolar. */
  credential: string;
}

/**
 * Fallo del almacén seguro del equipo al leer, guardar o borrar la sesión. Se
 * distingue de los de la API y de la red: nunca abre una sesión sin conexión.
 */
export class StorageError extends Error {
  constructor(cause?: unknown) {
    super(t('auth.storageFailed'), { cause });
    this.name = 'StorageError';
  }
}

/**
 * Dónde se guarda la sesión entre una apertura de la app y la siguiente. El
 * token de acceso nunca se guarda: vive en memoria y dura minutos.
 */
export interface TokenStorage {
  readonly transport: SessionTransport;
  /** Con qué plataforma se enrola este equipo como dispositivo. */
  readonly platform: Schemas['PlatformEnum'];
  /** La sesión guardada. Con `cookie` siempre es `null`: el token lo tiene el navegador. */
  read(): Promise<SavedSession | null>;
  /**
   * Guarda el token de renovación y el resumen de su sesión como una sola
   * unidad: nunca queda el token de una sesión con el resumen de otra. Con
   * `cookie` no guarda nada: la web solo recuerda el tema.
   */
  write(refreshToken: string, summary: SessionSummary): Promise<void>;
  /** Borra la sesión guardada. */
  clear(): Promise<void>;
  /**
   * Con `cookie`, la app no puede borrar la sesión por su cuenta: solo la API
   * retira la cookie. Si al salir no hubo red, queda pendiente y se termina de
   * cerrar la próxima vez que se abra la app.
   */
  isSignOutPending(): Promise<boolean>;
  setSignOutPending(pending: boolean): Promise<void>;
  /**
   * El dispositivo con que este equipo se enroló en ese negocio. Con `cookie`
   * siempre es `null`: la credencial la guarda el navegador en una cookie que la
   * app no ve, y la API liga la sesión por su cuenta.
   */
  readDevice(businessId: string): Promise<SavedDevice | null>;
  /**
   * Guarda la credencial del dispositivo de ese negocio. No se borra al cerrar
   * la sesión: el equipo sigue enrolado para quien entre después. Con `cookie`
   * no guarda nada.
   */
  writeDevice(businessId: string, device: SavedDevice): Promise<void>;
}

/**
 * Llave del formato anterior a la 5.6, que guardaba solo el token. Se sigue
 * leyendo para no sacar de su sesión a quien actualiza la app, y se borra al
 * guardar la sesión en el formato nuevo.
 */
export function storageKey(env: string): string {
  return `companion_${env}_refresh_token`;
}

/** Llave única de la sesión guardada (token y resumen juntos). Lleva el entorno para no mezclar `dev` con `test`. */
export function sessionKey(env: string): string {
  return `companion_${env}_session`;
}

/**
 * Llave de la marca de sesión cerrada, fuera del navegador: se pone antes de borrar la
 * sesión y se quita al terminar. Si el borrado falla, la marca impide volver a
 * abrir esa sesión, con o sin red. No guarda ningún dato de la sesión.
 */
export function closedSessionKey(env: string): string {
  return `companion_${env}_session_closed`;
}

/** Llave de la marca de cierre pendiente. No guarda ningún token ni dato de la sesión. */
export function signOutPendingKey(env: string): string {
  return `companion_${env}_sign_out_pending`;
}

/** Llave del dispositivo enrolado en un negocio. Hay una por negocio y no se borra al salir. */
export function deviceKey(env: string, businessId: string): string {
  return `companion_${env}_device_${businessId}`;
}

/** El dispositivo listo para guardarse. */
export function serializeDevice(device: SavedDevice): string {
  return JSON.stringify({ device_id: device.deviceId, credential: device.credential });
}

/** El dispositivo guardado, o `null` si lo guardado no tiene sus dos datos. */
export function parseDevice(raw: string | null): SavedDevice | null {
  if (!raw) {
    return null;
  }
  try {
    const stored = JSON.parse(raw) as { device_id?: unknown; credential?: unknown };
    return typeof stored.device_id === 'string' &&
      stored.device_id !== '' &&
      typeof stored.credential === 'string' &&
      stored.credential !== ''
      ? { deviceId: stored.device_id, credential: stored.credential }
      : null;
  } catch {
    return null;
  }
}

/** Lo que se guarda: el entorno, el token y el resumen, con la sesión, persona y negocio a los que pertenece. */
interface StoredSession {
  env: string;
  refresh_token: string;
  session_id: string;
  user_id: string;
  business_id: string;
  summary: SessionSummary;
}

/**
 * La sesión lista para guardarse en una sola escritura. Sin el correo de la
 * persona: los correos y teléfonos de personas no se guardan en el dispositivo.
 */
export function serializeSession(
  env: string,
  refreshToken: string,
  summary: SessionSummary,
): string {
  const stored: StoredSession = {
    env,
    refresh_token: refreshToken,
    session_id: summary.session_id,
    user_id: summary.user.id,
    business_id: summary.business.id,
    summary: { ...summary, user: { ...summary.user, email: null } },
  };
  return JSON.stringify(stored);
}

/**
 * La sesión guardada, solo si es de este entorno, trae su token y su resumen es
 * de la misma sesión, persona y negocio con que se guardó. Cualquier otra cosa
 * se ignora, como si no hubiera sesión.
 */
export function parseSession(env: string, raw: string | null): SavedSession | null {
  if (!raw) {
    return null;
  }
  try {
    const stored = JSON.parse(raw) as Partial<StoredSession>;
    const summary = stored.summary;
    const matches =
      stored.env === env &&
      typeof stored.refresh_token === 'string' &&
      stored.refresh_token !== '' &&
      summary !== undefined &&
      Array.isArray(summary.permissions) &&
      summary.session_id === stored.session_id &&
      summary.user.id === stored.user_id &&
      summary.business.id === stored.business_id;
    return matches ? { refreshToken: stored.refresh_token as string, summary } : null;
  } catch {
    return null;
  }
}
