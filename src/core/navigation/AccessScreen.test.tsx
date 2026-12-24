import { act, screen } from '@testing-library/react-native';

import { t } from '@/core/i18n';
import { createSignedInStore, renderWithApp } from '@/core/testing';

import { AccessScreen } from './AccessScreen';

const KEPT = 'access-kept-changes';

async function signedOut() {
  const { store } = await createSignedInStore([], {
    'POST /auth/logout/': () => ({ status: 204 }),
  });
  await renderWithApp(<AccessScreen />, store);
  await act(() => store.signOut());
  return store;
}

describe('la pantalla de acceso después de una sesión con cambios sin subir', () => {
  it('sin nada guardado no avisa', async () => {
    await signedOut();

    expect(await screen.findByText(t('auth.signInWithGoogle'))).toBeOnTheScreen();
    expect(screen.queryByTestId(KEPT)).toBeNull();
  });

  it('dice cuántos cambios quedaron guardados para esa cuenta en este equipo', async () => {
    const store = await signedOut();

    await act(async () => store.reportKeptChanges(2));

    expect(screen.getByTestId(KEPT)).toHaveTextContent(
      /quedaron guardados cambios sin subir de la cuenta que salió \(2\)/,
    );
    expect(screen.getByTestId(KEPT)).toHaveTextContent(/cuando esa cuenta vuelva a entrar aquí/);
    // El aviso no impide entrar con cualquier cuenta.
    expect(screen.getByText(t('auth.signInWithGoogle'))).toBeOnTheScreen();
  });
});
