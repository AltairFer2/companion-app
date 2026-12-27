/** La impresora de tickets en «Mi perfil»: solo en el escritorio y con una elegida. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { getDesktop, PrintError } from '@/core/desktop';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import type { FakeDesktop } from '@/core/testing/desktop';
import { createFakeDesktop } from '@/core/testing/desktop';

import { ProfileScreen } from './ProfileScreen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
  Slot: () => null,
  Redirect: () => null,
}));

jest.mock('@/core/desktop', () => ({
  ...jest.requireActual('@/core/desktop'),
  getDesktop: jest.fn(() => null),
}));

jest.mock('@/core/config', () => ({
  ...jest.requireActual('@/core/config'),
  getConfig: () => ({ env: 'dev', apiUrl: 'http://api.test' }),
}));

const TITLE = 'Impresora y cajón';
const KEY = 'companion_dev_printer';

const button = (name: string) => screen.getByRole('button', { name });
const select = () => screen.getByRole('combobox', { name: 'Impresora de tickets' });

async function renderProfile(desktop: FakeDesktop | null) {
  jest.mocked(getDesktop).mockReturnValue(desktop);
  const { store } = await createSignedInStore([]);
  await renderWithApp(<ProfileScreen />, store);
}

/** El perfil en un escritorio que ya recuerda una impresora. */
async function renderWith(settings: object, change: (desktop: FakeDesktop) => void = () => {}) {
  const desktop = createFakeDesktop();
  desktop.saved.set(KEY, JSON.stringify(settings));
  change(desktop);
  await renderProfile(desktop);
  await waitFor(() => expect(select()).toBeEnabled());
  return desktop;
}

const savedSettings = (desktop: FakeDesktop) =>
  JSON.parse(desktop.saved.get(KEY) ?? 'null') as unknown;

it('en el navegador y en Android no aparece', async () => {
  await renderProfile(null);

  expect(screen.getByText('Forma de vender')).toBeOnTheScreen();
  expect(screen.queryByText(TITLE)).toBeNull();
});

it('sin impresora elegida no deja probar nada, y abrir la pantalla no imprime', async () => {
  const desktop = createFakeDesktop();
  await renderProfile(desktop);
  await waitFor(() => expect(select()).toBeEnabled());

  expect(screen.getByText(TITLE)).toBeOnTheScreen();
  expect(screen.getByText('Sin impresora')).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: '80 mm' })).toBeChecked();
  expect(button('Imprimir prueba')).toBeDisabled();
  expect(button('Probar cajón')).toBeDisabled();
  expect(desktop.ticketPrinter.print).not.toHaveBeenCalled();
  expect(desktop.ticketPrinter.openDrawer).not.toHaveBeenCalled();
  expect(desktop.saved.size).toBe(0);
});

it('elegir la impresora, el papel y la impresión automática se recuerda en el equipo', async () => {
  const desktop = await renderWith({});

  await fireEvent.press(select());
  await fireEvent.press(await screen.findByRole('radio', { name: 'Tickets' }));
  await waitFor(() => expect(button('Imprimir prueba')).toBeEnabled());
  await fireEvent.press(screen.getByRole('radio', { name: '58 mm' }));
  await waitFor(() => expect(screen.getByRole('radio', { name: '58 mm' })).toBeChecked());
  await fireEvent.press(screen.getByRole('switch', { name: 'Imprimir el ticket al cobrar' }));

  await waitFor(() =>
    expect(savedSettings(desktop)).toEqual({ printer: 'Tickets', width: 58, autoPrint: false }),
  );
});

it('la prueba sale en la impresora elegida, con su ancho', async () => {
  const desktop = await renderWith({ printer: 'Tickets', width: 58 });

  await fireEvent.press(button('Imprimir prueba'));

  expect(await screen.findByText('La prueba se mandó a la impresora.')).toBeOnTheScreen();
  expect(desktop.ticketPrinter.print).toHaveBeenCalledTimes(1);
  expect(desktop.ticketPrinter.print).toHaveBeenCalledWith(
    'Tickets',
    expect.objectContaining({ width: 58 }),
  );
  expect(desktop.ticketPrinter.openDrawer).not.toHaveBeenCalled();
});

it('la prueba de cajón solo manda abrirlo', async () => {
  const desktop = await renderWith({ printer: 'Tickets' });

  await fireEvent.press(button('Probar cajón'));

  expect(await screen.findByText('Se mandó abrir el cajón.')).toBeOnTheScreen();
  expect(desktop.ticketPrinter.openDrawer).toHaveBeenCalledTimes(1);
  expect(desktop.ticketPrinter.openDrawer).toHaveBeenCalledWith('Tickets');
  expect(desktop.ticketPrinter.print).not.toHaveBeenCalled();
});

it('mientras una prueba está en camino no se puede mandar otra', async () => {
  let finish: () => void = () => undefined;
  const desktop = await renderWith({ printer: 'Tickets' }, ({ ticketPrinter }) =>
    ticketPrinter.print.mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve(undefined);
      }),
    ),
  );

  await fireEvent.press(button('Imprimir prueba'));

  expect(button('Imprimir prueba')).toBeDisabled();
  expect(button('Probar cajón')).toBeDisabled();
  await act(async () => finish());
  await waitFor(() => expect(button('Imprimir prueba')).toBeEnabled());
  expect(desktop.ticketPrinter.print).toHaveBeenCalledTimes(1);
});

it('si la impresora falla dice por qué y deja intentar de nuevo', async () => {
  await renderWith({ printer: 'Tickets' }, ({ ticketPrinter }) =>
    ticketPrinter.print.mockRejectedValue(new PrintError('printer_not_ready')),
  );

  await fireEvent.press(button('Imprimir prueba'));

  expect(await screen.findByText(/La impresora no está lista\./)).toBeOnTheScreen();
  expect(button('Imprimir prueba')).toBeEnabled();
});

it('avisa si Windows ya no tiene la impresora elegida y no la olvida', async () => {
  const desktop = await renderWith({ printer: 'Vieja', width: 58 });

  expect(await screen.findByText(/Windows ya no encuentra «Vieja»/)).toBeOnTheScreen();
  expect(savedSettings(desktop)).toEqual({ printer: 'Vieja', width: 58 });
});

it('si no se pudo consultar la lista ofrece reintentar', async () => {
  await renderWith({ printer: 'Tickets' }, ({ ticketPrinter }) =>
    ticketPrinter.list.mockRejectedValueOnce(new PrintError('queue_failed')),
  );
  const failure = 'No se pudo consultar qué impresoras hay en este equipo.';
  expect(await screen.findByText(failure)).toBeOnTheScreen();
  expect(screen.queryByText(/Windows ya no encuentra/)).toBeNull();

  await fireEvent.press(button('Reintentar'));

  await waitFor(() => expect(screen.queryByText(failure)).toBeNull());
});

it('si no se pudo guardar lo dice y conserva la anterior', async () => {
  await renderWith({ printer: 'Tickets' }, ({ secrets }) =>
    secrets.setItemAsync.mockRejectedValue(new Error('disco lleno')),
  );

  await fireEvent.press(screen.getByRole('radio', { name: '58 mm' }));

  expect(await screen.findByText(/No se pudo guardar la impresora/)).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: '80 mm' })).toBeChecked();
});
