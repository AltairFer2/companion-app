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
    // Solo se elige una foto de la galería (`ImageField`). `microphonePermission:
    // false` además bloquea el micrófono para toda la app. La cámara no se
    // bloquea aquí: ese bloqueo también es de toda la app y dejaría sin permiso
    // al lector de códigos.
    ['expo-image-picker', { microphonePermission: false }],
    // Lector de códigos con la cámara (`CameraScanner`). Solo vista previa: sin
    // micrófono ni grabación. `microphonePermission` es el texto de iOS, que
    // está fuera de alcance; en Android el sistema muestra el suyo.
    ['expo-camera', { microphonePermission: false, recordAudioAndroid: false }],
    // Selector de cuentas de Google en Android. Sin opciones toma la
    // configuración de `google-services.json`.
    '@react-native-google-signin/google-signin',
  ],
};

export default config;
