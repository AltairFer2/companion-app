/**
 * La mitad de web del lector de teclado, con un `document` mínimo simulado:
 * las pruebas corren con la plataforma Android, donde no existe. Las teclas son
 * eventos fabricados; no prueba un lector físico.
 */
import { renderHook } from '@testing-library/react-native';

import { useKeyboardScanner } from './useKeyboardScanner.web';

type Listener = (event: KeyboardEvent) => void;

const browserGlobals = globalThis as { document?: Document };
const originalDocument = browserGlobals.document;
let listeners: { listener: Listener; capture: boolean }[] = [];

beforeEach(() => {
  listeners = [];
  browserGlobals.document = {
    addEventListener: (type: string, listener: Listener, capture: boolean) => {
      if (type === 'keydown') {
        listeners.push({ listener, capture });
      }
    },
    removeEventListener: (_type: string, listener: Listener) => {
      listeners = listeners.filter((entry) => entry.listener !== listener);
    },
  } as unknown as Document;
});

afterEach(() => {
  browserGlobals.document = originalDocument;
});

let clock = 1000;

function press(key: string, target: object = { tagName: 'BODY' }, gap = 10) {
  clock += gap;
  const event = {
    key,
    timeStamp: clock,
    target,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    preventDefault: jest.fn(),
    stopPropagation: jest.fn(),
  };
  for (const { listener } of listeners) {
    listener(event as unknown as KeyboardEvent);
  }
  return event;
}

function read(code: string, target?: object) {
  for (const key of code) {
    press(key, target);
  }
  return press('Enter', target);
}

describe('useKeyboardScanner en web', () => {
  it('entrega lo que teclea el lector y retiene su Enter', async () => {
    const onScan = jest.fn();
    await renderHook(() => useKeyboardScanner(onScan));

    const enter = read('AZU-1', { tagName: 'DIV' });

    expect(onScan).toHaveBeenCalledWith('AZU-1');
    // El Enter no llega al botón que tenga el foco: no lo oprime.
    expect(enter.preventDefault).toHaveBeenCalledTimes(1);
    expect(enter.stopPropagation).toHaveBeenCalledTimes(1);
    // Se escucha antes que el control con foco.
    expect(listeners).toEqual([expect.objectContaining({ capture: true })]);
  });

  it.each([
    ['un campo de texto', { tagName: 'INPUT' }],
    ['un área de texto', { tagName: 'TEXTAREA' }],
    ['una lista', { tagName: 'SELECT' }],
    ['un texto editable', { tagName: 'DIV', isContentEditable: true }],
  ])('no toma como lectura lo escrito en %s', async (_case, target) => {
    const onScan = jest.fn();
    await renderHook(() => useKeyboardScanner(onScan));

    const enter = read('12345', target);

    expect(onScan).not.toHaveBeenCalled();
    expect(enter.preventDefault).not.toHaveBeenCalled();
    expect(enter.stopPropagation).not.toHaveBeenCalled();
  });

  it('un Enter que no cierra una lectura sigue su camino', async () => {
    await renderHook(() => useKeyboardScanner(jest.fn()));

    const enter = press('Enter');

    expect(enter.preventDefault).not.toHaveBeenCalled();
  });

  it('apagado no escucha', async () => {
    const onScan = jest.fn();
    await renderHook(() => useKeyboardScanner(onScan, false));

    read('AZU-1');

    expect(listeners).toHaveLength(0);
    expect(onScan).not.toHaveBeenCalled();
  });

  it('al apagarse a media lectura descarta lo tecleado', async () => {
    const onScan = jest.fn();
    const hook = await renderHook(
      ({ enabled }: { enabled: boolean }) => useKeyboardScanner(onScan, enabled),
      {
        initialProps: { enabled: true },
      },
    );
    press('A');
    press('Z');
    press('U');

    await hook.rerender({ enabled: false });
    await hook.rerender({ enabled: true });
    press('-');
    press('1');
    press('Enter');

    expect(onScan).not.toHaveBeenCalled();
  });

  it('usa siempre la función más reciente', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const hook = await renderHook(
      ({ onScan }: { onScan: jest.Mock }) => useKeyboardScanner(onScan),
      {
        initialProps: { onScan: first },
      },
    );

    await hook.rerender({ onScan: second });
    read('AZU-1');

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('AZU-1');
  });

  it('al cerrar la pantalla deja de escuchar', async () => {
    const hook = await renderHook(() => useKeyboardScanner(jest.fn()));

    await hook.unmount();

    expect(listeners).toHaveLength(0);
  });
});
