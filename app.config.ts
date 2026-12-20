import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'Companion Mitsu',
  slug: 'companion-mitsu',
  version: '0.1.0',
  scheme: 'companionmitsu',
  orientation: 'default',
  userInterfaceStyle: 'light',
  platforms: ['android', 'web'],
  android: {
    package: 'com.mitsu.companion',
    // Identifica la app ante Google y Firebase (ADR 0002). No se sube al
    // repositorio: al generar el proyecto nativo se indica dónde está la copia
    // local con la variable GOOGLE_SERVICES_JSON. Sin ella no se copia nada.
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
  },
  web: {
    bundler: 'metro',
    output: 'single',
  },
  plugins: [
    'expo-router',
    'expo-status-bar',
    'expo-font',
    'expo-secure-store',
    // Solo se elige una foto de la galería (`ImageField`): la app no usa la
    // cámara ni el micrófono, así que esos permisos no se piden.
    ['expo-image-picker', { cameraPermission: false, microphonePermission: false }],
    // Selector de cuentas de Google en Android. Sin opciones toma la
    // configuración de `google-services.json`.
    '@react-native-google-signin/google-signin',
  ],
};

export default config;
