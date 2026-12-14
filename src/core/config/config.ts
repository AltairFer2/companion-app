import { t } from '@/core/i18n';

export const COMPANION_ENVS = ['dev', 'test'] as const;

export type CompanionEnv = (typeof COMPANION_ENVS)[number];

export interface AppConfig {
  /** Entorno contra el que corre la app. */
  env: CompanionEnv;
  /** URL base de companion-api, sin diagonal final. */
  apiUrl: string;
}

/** Variables tal como llegan del entorno, antes de validarlas. */
export interface RawEnv {
  EXPO_PUBLIC_COMPANION_ENV?: string;
  EXPO_PUBLIC_API_URL?: string;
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

  return { env, apiUrl: apiUrl.replace(TRAILING_SLASHES_PATTERN, '') };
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
  });
  return cachedConfig;
}
