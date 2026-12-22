import { t } from '@/core/i18n';

export const COMPANION_ENVS = ['dev', 'test'] as const;

export type CompanionEnv = (typeof COMPANION_ENVS)[number];

export interface AppConfig {
  /** Entorno contra el que corre la app. */
  env: CompanionEnv;
  /** URL base de companion-api, sin diagonal final. */
  apiUrl: string;
  /**
   * Cifrar con SQLCipher las bases locales nuevas de Android (5.7). Solo en
   * `dev` y en una compilación de prueba que traiga SQLCipher: la instalación
   * principal no la activa y una base que ya existe no se migra.
   */
  localDbEncryption: boolean;
  /**
   * Pasar a una base cifrada la que ya existe en claro, sin perder su cola
   * (5.7). Solo junto con `localDbEncryption`, y contra un servicio de PowerSync
   * que atienda el modo de peticiones de puntos de control (1.24.0 o posterior).
   */
  localDbTransition: boolean;
}

/** Variables tal como llegan del entorno, antes de validarlas. */
export interface RawEnv {
  EXPO_PUBLIC_COMPANION_ENV?: string;
  EXPO_PUBLIC_API_URL?: string;
  EXPO_PUBLIC_LOCAL_DB_ENCRYPTION?: string;
  EXPO_PUBLIC_LOCAL_DB_TRANSITION?: string;
}

/** La configuración de entorno falta o no es válida. El mensaje dice qué corregir. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const HTTP_URL_PATTERN = /^https?:\/\/[^\s/?#]+[^\s]*$/i;
const TRAILING_SLASHES_PATTERN = /\/+$/;
/** El único valor que activa el cifrado de la base local. */
const LOCAL_DB_CIPHER = 'sqlcipher';
/** El único valor que activa el paso a la base cifrada: el modo del que depende. */
const LOCAL_DB_TRANSITION_MODE = 'requests';

function requireValue(name: keyof RawEnv, value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new ConfigError(t('config.missingVariable', { name }));
  }
  return trimmed;
}

function isCompanionEnv(value: string): value is CompanionEnv {
  return (COMPANION_ENVS as readonly string[]).includes(value);
}

/** Vacía, la base local va en claro. Solo `dev` acepta cifrarla. */
function parseLocalDbEncryption(value: string | undefined, env: CompanionEnv): boolean {
  const trimmed = value?.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed !== LOCAL_DB_CIPHER) {
    throw new ConfigError(t('config.invalidLocalDbEncryption', { value: trimmed }));
  }
  if (env !== 'dev') {
    throw new ConfigError(t('config.localDbEncryptionOnlyInDev'));
  }
  return true;
}

/** Vacía, una base que ya existe en claro sigue en claro. Solo vale con el cifrado activo. */
function parseLocalDbTransition(value: string | undefined, encryption: boolean): boolean {
  const trimmed = value?.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed !== LOCAL_DB_TRANSITION_MODE) {
    throw new ConfigError(t('config.invalidLocalDbTransition', { value: trimmed }));
  }
  if (!encryption) {
    throw new ConfigError(t('config.localDbTransitionNeedsEncryption'));
  }
  return true;
}

/** Valida las variables de entorno y devuelve la configuración. Lanza `ConfigError` si algo falta. */
export function parseConfig(raw: RawEnv): AppConfig {
  const env = requireValue('EXPO_PUBLIC_COMPANION_ENV', raw.EXPO_PUBLIC_COMPANION_ENV);
  if (!isCompanionEnv(env)) {
    throw new ConfigError(t('config.invalidEnv', { value: env }));
  }

  const apiUrl = requireValue('EXPO_PUBLIC_API_URL', raw.EXPO_PUBLIC_API_URL);
  if (!HTTP_URL_PATTERN.test(apiUrl)) {
    throw new ConfigError(t('config.invalidApiUrl', { value: apiUrl }));
  }

  const localDbEncryption = parseLocalDbEncryption(raw.EXPO_PUBLIC_LOCAL_DB_ENCRYPTION, env);
  return {
    env,
    apiUrl: apiUrl.replace(TRAILING_SLASHES_PATTERN, ''),
    localDbEncryption,
    localDbTransition: parseLocalDbTransition(
      raw.EXPO_PUBLIC_LOCAL_DB_TRANSITION,
      localDbEncryption,
    ),
  };
}

let cachedConfig: AppConfig | undefined;

/**
 * Configuración de la app. Se valida la primera vez que se pide y falla con un
 * mensaje claro si falta alguna variable.
 */
export function getConfig(): AppConfig {
  // Expo sustituye `process.env.EXPO_PUBLIC_*` al empaquetar solo si se
  // escribe completo y literal: no se puede leer con un nombre calculado.
  cachedConfig ??= parseConfig({
    EXPO_PUBLIC_COMPANION_ENV: process.env.EXPO_PUBLIC_COMPANION_ENV,
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_LOCAL_DB_ENCRYPTION: process.env.EXPO_PUBLIC_LOCAL_DB_ENCRYPTION,
    EXPO_PUBLIC_LOCAL_DB_TRANSITION: process.env.EXPO_PUBLIC_LOCAL_DB_TRANSITION,
  });
  return cachedConfig;
}
