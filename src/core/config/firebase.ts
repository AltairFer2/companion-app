import { t } from '@/core/i18n';

import type { CompanionEnv } from './config';
import { ConfigError, getConfig } from './config';

/** Datos públicos del proyecto de Firebase con el que se inicia sesión con Google. */
export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  /** URL del emulador de Firebase Auth. Solo existe en `dev`. */
  emulatorUrl?: string;
  /**
   * Correo de la cuenta de prueba con la que Android y el escritorio entran al
   * emulador: ahí la app no recibe qué cuenta se eligió (en web se la da la
   * ventana del emulador), así que se elige aquí. Solo existe con el emulador.
   */
  emulatorAccount?: string;
  /**
   * Id del cliente web de OAuth del proyecto (el de tipo 3 en
   * `google-services.json`). El selector de cuentas de Android lo necesita
   * para que Google entregue un token que Firebase acepte. Es un dato público.
   */
  googleWebClientId?: string;
  /**
   * Cliente de OAuth de tipo «app de escritorio» del mismo proyecto. Google pide también
   * su clave, pero no la considera secreta: va dentro del programa instalado, y lo que
   * protege el acceso es PKCE.
   */
  googleDesktopClientId?: string;
  googleDesktopClientSecret?: string;
}

export interface RawFirebaseEnv {
  EXPO_PUBLIC_FIREBASE_API_KEY?: string;
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN?: string;
  EXPO_PUBLIC_FIREBASE_PROJECT_ID?: string;
  EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL?: string;
  EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT?: string;
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?: string;
  EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_ID?: string;
  EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_SECRET?: string;
}

function requireValue(name: keyof RawFirebaseEnv, value: string | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new ConfigError(t('config.missingVariable', { name }));
  }
  return trimmed;
}

/**
 * Valida las variables de Firebase. El emulador entrega tokens sin firma, así
 * que solo se acepta en `dev`: la API hace la misma comprobación.
 */
export function parseFirebaseConfig(raw: RawFirebaseEnv, env: CompanionEnv): FirebaseConfig {
  const emulatorUrl = raw.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL?.trim() || undefined;
  if (emulatorUrl && env !== 'dev') {
    throw new ConfigError(t('config.emulatorOnlyInDev'));
  }
  const emulatorAccount = raw.EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT?.trim() || undefined;
  if (emulatorAccount && !emulatorUrl) {
    throw new ConfigError(t('config.emulatorAccountWithoutEmulator'));
  }
  return {
    apiKey: requireValue('EXPO_PUBLIC_FIREBASE_API_KEY', raw.EXPO_PUBLIC_FIREBASE_API_KEY),
    authDomain: requireValue(
      'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
      raw.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    ),
    projectId: requireValue('EXPO_PUBLIC_FIREBASE_PROJECT_ID', raw.EXPO_PUBLIC_FIREBASE_PROJECT_ID),
    emulatorUrl,
    emulatorAccount,
    googleWebClientId: raw.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || undefined,
    googleDesktopClientId: raw.EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_ID?.trim() || undefined,
    googleDesktopClientSecret: raw.EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_SECRET?.trim() || undefined,
  };
}

let cachedConfig: FirebaseConfig | undefined;

/** Configuración de Firebase. Se valida la primera vez que se pide. */
export function getFirebaseConfig(): FirebaseConfig {
  // Expo sustituye `process.env.EXPO_PUBLIC_*` solo si se escribe completo y literal.
  cachedConfig ??= parseFirebaseConfig(
    {
      EXPO_PUBLIC_FIREBASE_API_KEY: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
      EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
      EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL,
      EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT: process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT,
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
      EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_ID,
      EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_SECRET:
        process.env.EXPO_PUBLIC_GOOGLE_DESKTOP_CLIENT_SECRET,
    },
    getConfig().env,
  );
  return cachedConfig;
}
