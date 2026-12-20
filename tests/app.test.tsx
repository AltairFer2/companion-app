/**
 * Prueba de humo: monta las rutas reales de `app/` con Expo Router y comprueba
 * que la app protege sus pantallas y abre en el inicio de sesión.
 */
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

describe('arranque de la app', () => {
  const originalEnv = { ...process.env };

  beforeAll(() => {
    process.env.EXPO_PUBLIC_COMPANION_ENV = 'dev';
    process.env.EXPO_PUBLIC_API_URL = 'http://localhost:8000';
    process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'clave-publica';
    process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = 'proyecto.firebaseapp.com';
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'proyecto';
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('sin sesión, la ruta inicial manda al inicio de sesión', async () => {
    const { getPathname } = await renderRouter('./app');

    await waitFor(() => expect(getPathname()).toBe('/login'));
    expect(screen.getByRole('heading', { name: 'Companion Mitsu' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Continuar con Google' })).toBeOnTheScreen();
  });

  it('sin sesión, una ruta protegida escrita a mano también manda al inicio de sesión', async () => {
    const { getPathname } = await renderRouter('./app', { initialUrl: '/catalog/products' });

    await waitFor(() => expect(getPathname()).toBe('/login'));
    expect(screen.queryByRole('heading', { name: 'Productos' })).toBeNull();
  });

  it('en Android sin el cliente web de Google, el inicio dice qué variable falta', async () => {
    // La configuración de Firebase se valida al iniciar sesión: la app abre igual.
    await renderRouter('./app', { initialUrl: '/login' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Continuar con Google' }));

    expect(await screen.findByText(/EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID/)).toBeOnTheScreen();
  });

  it('la muestra de componentes sigue disponible en su ruta', async () => {
    await renderRouter('./app', { initialUrl: '/showcase' });

    expect(screen.getByRole('heading', { name: 'Texto y acomodo' })).toBeOnTheScreen();
  });
});
