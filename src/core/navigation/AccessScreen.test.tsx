import { act, fireEvent, screen } from '@testing-library/react-native';

import { SessionStore, SignInCancelledError } from '@/core/auth';
import { t } from '@/core/i18n';
import {
  createFakeApi,
  createFakeIdentity,
  createMemoryStorage,
  createSignedInStore,
  renderWithApp,
  TEST_API_URL,
} from '@/core/testing';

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

describe('mientras Google está abierto en otro programa', () => {
  async function waiting(canCancel: boolean) {
    let stop: (error: Error) => void = () => undefined;
    const identity = createFakeIdentity();
    identity.signIn.mockReturnValue(new Promise((_resolve, reject) => (stop = reject)));
    const cancel = jest.fn(async () => stop(new SignInCancelledError()));
    const store = new SessionStore({
      baseUrl: TEST_API_URL,
      identity: canCancel ? { ...identity, cancel } : identity,
      storage: createMemoryStorage(),
      fetch: createFakeApi({}).fetch,
    });
    await store.restore();
    await renderWithApp(<AccessScreen />, store);
    expect(screen.queryByText(t('auth.desktopWaiting'))).toBeNull();
    await fireEvent.press(screen.getByText(t('auth.signInWithGoogle')));
    return cancel;
  }

  it('dice a dónde ir y deja cancelar, sin mostrar un error', async () => {
    const cancel = await waiting(true);
    expect(screen.getByText(t('auth.desktopWaiting'))).toBeOnTheScreen();

    await fireEvent.press(screen.getByText(t('common.cancel')));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(t('auth.signInWithGoogle'))).toBeOnTheScreen();
    expect(screen.queryByText(t('auth.desktopWaiting'))).toBeNull();
    expect(screen.queryByText(/sign-in-cancelled/)).toBeNull();
  });

  it('donde no se puede cancelar, no lo ofrece', async () => {
    await waiting(false);

    expect(screen.queryByText(t('auth.desktopWaiting'))).toBeNull();
    expect(screen.queryByText(t('common.cancel'))).toBeNull();
  });
});
