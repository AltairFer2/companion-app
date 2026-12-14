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
  ],
};

export default config;
