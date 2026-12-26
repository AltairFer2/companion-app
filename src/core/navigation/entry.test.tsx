/**
 * A dónde entra la persona al abrir la app: quien vende de la forma rápida va
 * directo a Productos, una sola vez, y sin que la preferencia conceda nada.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';

import type { SaleMode, SaleModeStorage } from '@/core/settings';
import { useSaleMode } from '@/core/settings';
import { createMemorySaleModeStorage, createSignedInStore, renderWithApp } from '@/core/testing';
import { Button } from '@/ui';
import { EXPANDED_TEST_WIDTH, setWindowWidth } from '@/ui/testing/window';

import { EntryProvider } from './entry';
import { HomeRoute } from './routes';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
  Slot: () => null,
  // El salto se deja a la vista, con su destino, para poder leerlo en pantalla.
  Redirect: ({ href }: { href: string }) => {
    const { createElement } = jest.requireActual<typeof import('react')>('react');
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return createElement(Text, null, `Salto a ${href}`);
  },
}));

const SELL = 'ventas.venta.crear';
const SEE_PRODUCTS = 'catalogo.producto.ver';
const TO_PRODUCTS = 'Salto a /catalog/products';
const JUMP = /^Salto a /;
const HOME = 'Accesos directos';
const BACK_HOME = 'Volver a Inicio';
const NEW_SESSION = 'Entrar de nuevo';
const CHOOSE_QUICK = 'Elegir venta rápida';

/**
 * El marco de la app en chico: `Volver a Inicio` monta Inicio otra vez, como al
 * regresar a él desde el menú, y `Entrar de nuevo` monta el marco entero, como
 * al iniciar sesión otra vez.
 */
function Shell() {
  const [visit, setVisit] = useState(0);
  const [session, setSession] = useState(0);
  const { setMode } = useSaleMode();
  return (
    <>
      <EntryProvider key={session}>
        <HomeRoute key={visit} />
      </EntryProvider>
      <Button label={BACK_HOME} onPress={() => setVisit((current) => current + 1)} />
      <Button label={NEW_SESSION} onPress={() => setSession((current) => current + 1)} />
      <Button label={CHOOSE_QUICK} onPress={() => setMode('quick')} />
    </>
  );
}

async function open(permissions: string[], storage: SaleModeStorage) {
  const { store } = await createSignedInStore(permissions);
  await renderWithApp(<Shell />, store, undefined, storage);
}

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

beforeEach(async () => {
  jest.clearAllMocks();
  await setWindowWidth(EXPANDED_TEST_WIDTH);
});

describe('entrada a la app', () => {
  it('vendiendo rápido, quien puede vender entra directo a Productos', async () => {
    await open([SELL], createMemorySaleModeStorage('quick'));

    expect(await screen.findByText(TO_PRODUCTS)).toBeOnTheScreen();
    expect(screen.queryByText(HOME)).toBeNull();
  });

  it('vendiendo de la forma completa se entra a Inicio, como siempre', async () => {
    await open([SELL], createMemorySaleModeStorage());

    expect(await screen.findByText(HOME)).toBeOnTheScreen();
    expect(screen.queryByText(JUMP)).toBeNull();
  });

  it('la preferencia no concede nada: sin permiso de vender se entra a Inicio', async () => {
    await open([SEE_PRODUCTS], createMemorySaleModeStorage('quick'));

    expect(await screen.findByText(HOME)).toBeOnTheScreen();
    expect(screen.queryByText(JUMP)).toBeNull();
  });

  it('se decide una sola vez: después, Inicio es Inicio', async () => {
    await open([SELL], createMemorySaleModeStorage('quick'));
    await screen.findByText(TO_PRODUCTS);

    await press(BACK_HOME);

    expect(await screen.findByText(HOME)).toBeOnTheScreen();
    expect(screen.queryByText(JUMP)).toBeNull();
  });

  it('elegir la venta rápida con la app ya abierta no saca de Inicio', async () => {
    await open([SELL], createMemorySaleModeStorage());
    await screen.findByText(HOME);

    await press(CHOOSE_QUICK);
    expect(screen.getByText(HOME)).toBeOnTheScreen();
    await press(BACK_HOME);

    expect(await screen.findByText(HOME)).toBeOnTheScreen();
    expect(screen.queryByText(JUMP)).toBeNull();
  });

  it('quien entra después, en el mismo equipo, vuelve a entrar directo a Productos', async () => {
    await open([SELL], createMemorySaleModeStorage('quick'));
    await screen.findByText(TO_PRODUCTS);
    await press(BACK_HOME);
    await screen.findByText(HOME);

    await press(NEW_SESSION);

    expect(await screen.findByText(TO_PRODUCTS)).toBeOnTheScreen();
    expect(screen.queryByText(HOME)).toBeNull();
  });

  it('mientras el equipo no dice qué recordaba, ni Inicio ni Productos: espera', async () => {
    let release: (mode: SaleMode | null) => void = () => undefined;
    const slow: SaleModeStorage = {
      read: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      write: () => Promise.resolve(),
    };
    await open([SELL], slow);

    expect(screen.queryByText(HOME)).toBeNull();
    expect(screen.queryByText(JUMP)).toBeNull();

    await act(async () => release('quick'));

    expect(await screen.findByText(TO_PRODUCTS)).toBeOnTheScreen();
    expect(screen.queryByText(HOME)).toBeNull();
  });
});
