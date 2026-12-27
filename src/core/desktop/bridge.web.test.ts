import type { DesktopBridge, Ticket } from './bridge.types';
import { getDesktop } from './bridge.web';
import { PrintError } from './printError';
import { loadTauriCore } from './tauriCore';

const TICKET: Ticket = { width: 80, lines: [{ text: 'Total', bold: true }] };

const mockInvoke = jest.fn();
jest.mock('./tauriCore', () => ({
  loadTauriCore: jest.fn(() => Promise.resolve({ invoke: mockInvoke })),
}));

function setTauriMark(value: unknown) {
  Object.assign(globalThis, { isTauri: value });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'isTauri');
  mockInvoke.mockReset();
  jest.mocked(loadTauriCore).mockClear();
});

describe('puente con el escritorio', () => {
  it('en el navegador no hay escritorio', () => {
    expect(getDesktop()).toBeNull();
  });

  it('una marca que no puso Tauri no abre el escritorio', () => {
    setTauriMark('true');

    expect(getDesktop()).toBeNull();
  });

  it('la biblioteca de Tauri no se carga hasta llamar a un comando', async () => {
    setTauriMark(true);
    const desktop = getDesktop();
    expect(loadTauriCore).not.toHaveBeenCalled();

    await desktop?.shellVersion();
    expect(loadTauriCore).toHaveBeenCalledTimes(1);
  });

  it('en la ventana de escritorio pide la versión con su comando', async () => {
    setTauriMark(true);
    mockInvoke.mockResolvedValue('0.1.0');

    await expect(getDesktop()?.shellVersion()).resolves.toBe('0.1.0');
    expect(mockInvoke).toHaveBeenCalledWith('shell_version', undefined);
  });

  it('el retorno local da su dirección en este equipo', async () => {
    setTauriMark(true);
    mockInvoke.mockResolvedValue(50123);

    await expect(getDesktop()?.openCallback()).resolves.toBe('http://127.0.0.1:50123/');
    expect(mockInvoke).toHaveBeenCalledWith('auth_callback_start', undefined);
  });

  it.each([
    [
      'auth_callback_wait',
      { url: 'https://a', state: 's' },
      (d) => d.waitForCallback('https://a', 's'),
    ],
    ['auth_callback_cancel', undefined, (d) => d.cancelCallback()],
    ['secret_read', { name: 'n' }, (d) => d.secrets.getItemAsync('n')],
    ['secret_write', { name: 'n', value: 'v' }, (d) => d.secrets.setItemAsync('n', 'v')],
    ['secret_delete', { name: 'n' }, (d) => d.secrets.deleteItemAsync('n')],
    ['list_printers', undefined, (d) => d.ticketPrinter.list()],
    [
      'print_ticket',
      { printer: 'Tickets', ticket: TICKET },
      (d) => d.ticketPrinter.print('Tickets', TICKET),
    ],
    ['open_cash_drawer', { printer: 'Tickets' }, (d) => d.ticketPrinter.openDrawer('Tickets')],
  ] as [string, object | undefined, (desktop: DesktopBridge) => Promise<unknown>][])(
    'pide %s con sus datos',
    async (command, args, act) => {
      setTauriMark(true);
      await act(getDesktop() as DesktopBridge);

      expect(mockInvoke).toHaveBeenCalledWith(command, args);
    },
  );

  it('si el comando falla, el error llega a quien llamó', async () => {
    setTauriMark(true);
    mockInvoke.mockRejectedValue(new Error('no permitido'));

    await expect(getDesktop()?.shellVersion()).rejects.toThrow('no permitido');
  });

  it.each([
    [{ code: 'printer_not_found' }, 'printer_not_found', ''],
    [{ code: 'queue_failed', detail: 'Acceso denegado.' }, 'queue_failed', 'Acceso denegado.'],
    [{ code: 'otro' }, 'unknown', '[object Object]'],
    ['Command print_ticket not allowed', 'unknown', 'Command print_ticket not allowed'],
    [undefined, 'unknown', 'undefined'],
  ])('una falla de la impresora (%j) llega con su código', async (failure, code, detail) => {
    setTauriMark(true);
    mockInvoke.mockRejectedValue(failure);
    const { ticketPrinter } = getDesktop() as DesktopBridge;

    for (const attempt of [
      ticketPrinter.list(),
      ticketPrinter.print('Tickets', TICKET),
      ticketPrinter.openDrawer('Tickets'),
    ]) {
      const error: unknown = await attempt.catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(PrintError);
      expect(error).toMatchObject({ code, detail });
    }
  });
});
