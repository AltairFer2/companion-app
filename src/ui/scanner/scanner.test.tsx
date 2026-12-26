/**
 * El lector de códigos sin cámara ni lector reales: la cámara es la caja que
 * simula `jest.setup.ts`, a la que aquí se le entregan cuadros. Esto prueba
 * qué hace la app con lo que recibe, no que la cámara de un dispositivo lea.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useCameraPermissions } from 'expo-camera';
import { useCallback, useState } from 'react';
import type { AppStateStatus } from 'react-native';
import { AppState, Linking } from 'react-native';

import { CAMERA_SCANNER_SUPPORTED, CameraScanner } from './CameraScanner';
import type { ScanKey } from './keyboardScan';
import { createKeyboardScan, SCAN_KEY_GAP_MS } from './keyboardScan';
import { useKeyboardScanner } from './useKeyboardScanner';

describe('createKeyboardScan', () => {
  const FIELD = { editable: false, modified: false };

  /** Teclea de corrido, con la pausa dada entre teclas, y devuelve qué teclas se retuvieron. */
  function type(
    scan: ReturnType<typeof createKeyboardScan>,
    keys: readonly string[],
    { start = 1000, gap = 10, ...rest }: Partial<ScanKey> & { start?: number; gap?: number } = {},
  ): boolean[] {
    return keys.map((key, index) =>
      scan.handle({ ...FIELD, ...rest, key, time: start + index * gap }),
    );
  }

  it('un código tecleado de corrido y cerrado con Enter es una lectura', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);

    const held = type(scan, [...'AZU-1', 'Enter']);

    expect(onScan).toHaveBeenCalledWith('AZU-1');
    expect(onScan).toHaveBeenCalledTimes(1);
    // Solo se retiene el Enter que cierra la lectura.
    expect(held).toEqual([false, false, false, false, false, true]);
  });

  it('las mayúsculas del lector no cortan el código', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);

    type(scan, ['Shift', 'P', '0', '0', '2', 'Enter']);

    expect(onScan).toHaveBeenCalledWith('P002');
  });

  it('lo tecleado despacio, como una persona, no es una lectura', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);

    const held = type(scan, [...'AZU-1', 'Enter'], { gap: SCAN_KEY_GAP_MS + 1 });

    expect(onScan).not.toHaveBeenCalled();
    expect(held.every((kept) => !kept)).toBe(true);
  });

  it('un Enter que llega tarde no cierra lo que quedó tecleado', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);
    type(scan, [...'AZU-1']);

    expect(scan.handle({ ...FIELD, key: 'Enter', time: 5000 })).toBe(false);
    expect(onScan).not.toHaveBeenCalled();
  });

  it('lo escrito en un campo nunca es una lectura', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);

    const held = type(scan, [...'12345', 'Enter'], { editable: true });

    expect(onScan).not.toHaveBeenCalled();
    expect(held.every((kept) => !kept)).toBe(true);
  });

  it('lo que empezó en un campo no se junta con lo que sigue fuera de él', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);
    type(scan, [...'99'], { editable: true });

    type(scan, [...'AZU-1', 'Enter'], { start: 1020 });

    expect(onScan).toHaveBeenCalledWith('AZU-1');
  });

  it('un atajo de teclado descarta lo tecleado', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);
    type(scan, [...'AZU']);

    scan.handle({ editable: false, modified: true, key: 'c', time: 1030 });
    scan.handle({ ...FIELD, key: 'Enter', time: 1040 });

    expect(onScan).not.toHaveBeenCalled();
  });

  it('un Enter suelto o con muy pocas teclas no es una lectura', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);

    expect(scan.handle({ ...FIELD, key: 'Enter', time: 1000 })).toBe(false);
    expect(type(scan, ['a', 'b', 'Enter'], { start: 2000 })).toEqual([false, false, false]);
    expect(onScan).not.toHaveBeenCalled();
  });

  it('después de una lectura empieza otra desde cero', () => {
    const onScan = jest.fn();
    const scan = createKeyboardScan(onScan);

    type(scan, [...'AZU-1', 'Enter']);
    type(scan, [...'AZU-1', 'Enter'], { start: 1500 });

    expect(onScan.mock.calls).toEqual([['AZU-1'], ['AZU-1']]);
  });
});

describe('useKeyboardScanner en Android', () => {
  it('no escucha nada: ahí se lee con la cámara', () => {
    expect(useKeyboardScanner(jest.fn())).toBeUndefined();
  });
});

const GRANTED = { granted: true, status: 'granted', canAskAgain: true, expires: 'never' };
const UNDETERMINED = { ...GRANTED, granted: false, status: 'undetermined' };
const DENIED = { ...GRANTED, granted: false, status: 'denied' };
const BLOCKED = { ...DENIED, canAskAgain: false };

function setPermission(permission: object | null) {
  const request = jest.fn(() => Promise.resolve(permission));
  jest
    .mocked(useCameraPermissions)
    .mockImplementation(() => [permission, request, jest.fn()] as never);
  return request;
}

/**
 * El permiso como lo guarda el dispositivo: cambia fuera de la app y la ventana
 * no se entera hasta que lo consulta, igual que con el hook de `expo-camera`.
 */
function setDevicePermission(initial: object) {
  let current = initial;
  const request = jest.fn(() => Promise.resolve(current));
  const query = jest.fn(() => current);
  function useDevicePermission() {
    const [permission, setKnown] = useState(initial);
    const get = useCallback(() => {
      const answer = query();
      setKnown(answer);
      return Promise.resolve(answer);
    }, []);
    return [permission, request, get] as never;
  }
  jest.mocked(useCameraPermissions).mockImplementation(useDevicePermission);
  return {
    request,
    query,
    change: (next: object) => {
      current = next;
    },
  };
}

/** La app que pasa a otro estado: al fondo al abrir los ajustes, activa al regresar. */
function listenAppState() {
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'change') {
      listeners.add(listener);
    }
    return { remove: () => listeners.delete(listener) } as never;
  });
  return {
    listeners,
    go: (state: AppStateStatus) =>
      act(async () => {
        listeners.forEach((listener) => listener(state));
      }),
  };
}

async function frame(data: string): Promise<void> {
  await fireEvent(screen.getByTestId('camera'), 'barcodeScanned', { data, type: 'code128' });
}

const NEXT = 'Escanear siguiente';
const nextButton = () => screen.queryByRole('button', { name: NEXT });
const HINT = 'Acerca el código a la cámara. Se lee un código a la vez.';
const HINT_PAUSED =
  'Lectura en pausa. Toca «Escanear siguiente» para leer otro código o el mismo otra vez.';

/** Si el botón está en el contenido de la ventana, que se desplaza, y no en su pie fijo. */
function isInBody(name: string): boolean {
  let node = screen.getByRole('button', { name }).parent;
  while (node && node.type !== 'RCTScrollView') {
    node = node.parent;
  }
  return node !== null;
}

type FrameHandler = ((event: { data: string }) => void) | undefined;
/** Lo que la cámara tiene para entregar cuadros: nada mientras la lectura está en pausa. */
const frameHandler = () => screen.getByTestId('camera').props.onBarcodeScanned as FrameHandler;

describe('CameraScanner', () => {
  let now = 0;

  beforeEach(() => {
    jest.clearAllMocks();
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    setPermission(GRANTED);
  });

  afterEach(() => jest.restoreAllMocks());

  const renderScanner = async (props: Partial<Parameters<typeof CameraScanner>[0]> = {}) => {
    const onScan = jest.fn();
    const onClose = jest.fn();
    await render(
      <CameraScanner
        onClose={onClose}
        onScan={onScan}
        testID="camera"
        title="Escanear código"
        visible
        {...props}
      />,
    );
    return { onScan, onClose };
  };

  it('en Android se ofrece', () => {
    expect(CAMERA_SCANNER_SUPPORTED).toBe(true);
  });

  it('cerrada no enciende la cámara ni pide el permiso', async () => {
    const request = setPermission(UNDETERMINED);

    await renderScanner({ visible: false });

    expect(screen.queryByTestId('camera')).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('la imagen cabe completa en su recuadro, sin desbordarse sobre la pantalla', async () => {
    await renderScanner();

    // Con una proporción fija, `expo-camera` encaja la imagen en lugar de ampliarla.
    expect(screen.getByTestId('camera').props.ratio).toBe('4:3');
  });

  it('entrega el código leído, sin espacios alrededor', async () => {
    const { onScan } = await renderScanner();

    await frame(' AZU-1\n');

    expect(onScan).toHaveBeenCalledWith('AZU-1');
  });

  it('muchos cuadros del mismo código son una sola lectura', async () => {
    const { onScan } = await renderScanner();

    for (let index = 0; index < 30; index += 1) {
      now += 33;
      await frame('AZU-1');
    }

    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it('después de una lectura no pasa ningún otro cuadro, ni del mismo código ni de otro', async () => {
    const { onScan } = await renderScanner();
    await frame('AZU-1');

    await frame('AZU-1');
    await frame('CUA-R');

    expect(onScan.mock.calls).toEqual([['AZU-1']]);
  });

  it('los cuadros que llegan juntos, antes de que la pantalla cambie, son una sola lectura', async () => {
    const { onScan } = await renderScanner();
    const deliver = frameHandler();

    await act(async () => {
      deliver?.({ data: 'AZU-1' });
      deliver?.({ data: 'AZU-1' });
      deliver?.({ data: 'CUA-R' });
    });

    expect(onScan.mock.calls).toEqual([['AZU-1']]);
  });

  it('esperar no rearma la lectura: tras una pausa larga el código no se lee otra vez', async () => {
    const { onScan } = await renderScanner();
    await frame('AZU-1');

    // Que la cámara calle diez minutos no dice que el producto salió de su vista.
    now += 10 * 60_000;
    await frame('AZU-1');
    now += 33;
    await frame('AZU-1');
    now += 10 * 60_000;
    await frame('AZU-1');

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(nextButton()).toBeOnTheScreen();
  });

  it('en pausa deja de pedirle cuadros a la cámara', async () => {
    await renderScanner();
    expect(frameHandler()).toBeDefined();

    await frame('AZU-1');
    expect(frameHandler()).toBeUndefined();

    await fireEvent.press(screen.getByRole('button', { name: NEXT }));
    expect(frameHandler()).toBeDefined();
  });

  it('«Escanear siguiente» solo se ofrece después de una lectura, y lo explica', async () => {
    await renderScanner();
    expect(nextButton()).toBeNull();
    expect(screen.getByText(HINT)).toBeOnTheScreen();

    await frame('AZU-1');

    expect(nextButton()).toBeOnTheScreen();
    expect(screen.getByText(HINT_PAUSED)).toBeOnTheScreen();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it('«Escanear siguiente» va con el resultado y no en el pie, donde descansa la mano', async () => {
    await renderScanner({ caption: 'Carrito (2) · $35.00' });
    await frame('AZU-1');

    expect(isInBody(NEXT)).toBe(true);
    // Al pie, en el borde de la ventana, solo queda cerrar.
    expect(isInBody('Listo')).toBe(false);
  });

  it('solo «Escanear siguiente» rearma la lectura, también para el mismo código', async () => {
    const { onScan } = await renderScanner();
    await frame('AZU-1');

    await fireEvent.press(screen.getByRole('button', { name: NEXT }));

    expect(nextButton()).toBeNull();
    expect(screen.getByText(HINT)).toBeOnTheScreen();
    await frame('AZU-1');
    await frame('AZU-1');
    expect(onScan.mock.calls).toEqual([['AZU-1'], ['AZU-1']]);
    // La segunda lectura vuelve a pausar.
    expect(nextButton()).toBeOnTheScreen();
  });

  it('un cuadro sin texto no es una lectura ni pausa la cámara', async () => {
    const { onScan } = await renderScanner();

    await frame('   ');

    expect(onScan).not.toHaveBeenCalled();
    expect(nextButton()).toBeNull();
    await frame('AZU-1');
    expect(onScan.mock.calls).toEqual([['AZU-1']]);
  });

  it('muestra el aviso de la última lectura y la línea que la acompaña', async () => {
    await renderScanner({
      notice: { tone: 'warning', message: 'Ningún producto tiene ese código.' },
      caption: 'Carrito (2) · $35.00',
    });

    expect(screen.getByText('Ningún producto tiene ese código.')).toBeOnTheScreen();
    expect(screen.getByText('Carrito (2) · $35.00')).toBeOnTheScreen();
  });

  it('al abrirse por primera vez pide el permiso, una sola vez', async () => {
    const request = setPermission(UNDETERMINED);

    await renderScanner();

    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('camera')).toBeNull();
  });

  it('con el permiso denegado lo explica y deja pedirlo otra vez', async () => {
    const request = setPermission(DENIED);
    const { onScan } = await renderScanner();

    expect(screen.getByText('Sin permiso para usar la cámara')).toBeOnTheScreen();
    expect(screen.queryByTestId('camera')).toBeNull();
    // Denegado no se vuelve a pedir solo: lo pide la persona.
    expect(request).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Permitir la cámara' }));

    expect(request).toHaveBeenCalledTimes(1);
    expect(onScan).not.toHaveBeenCalled();
  });

  it('con el permiso bloqueado manda a los ajustes del dispositivo', async () => {
    const request = setPermission(BLOCKED);
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    await renderScanner();

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir ajustes' }));

    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByTestId('camera')).toBeNull();
  });

  it('concedido en los ajustes, al regresar enciende la cámara sin reabrir la ventana', async () => {
    const app = listenAppState();
    const device = setDevicePermission(BLOCKED);
    const { onScan, onClose } = await renderScanner();
    expect(screen.getByRole('button', { name: 'Abrir ajustes' })).toBeOnTheScreen();

    await app.go('background');
    device.change(GRANTED);
    // En el fondo no se consulta nada: se espera a que la persona regrese.
    expect(device.query).not.toHaveBeenCalled();
    await app.go('active');

    expect(screen.queryByRole('button', { name: 'Abrir ajustes' })).toBeNull();
    await frame('AZU-1');
    expect(onScan).toHaveBeenCalledWith('AZU-1');
    expect(device.request).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('si regresa sin haberlo concedido, sigue ofreciendo los ajustes y no pide nada', async () => {
    const app = listenAppState();
    const device = setDevicePermission(BLOCKED);
    await renderScanner();

    await app.go('background');
    await app.go('active');

    expect(device.query).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Abrir ajustes' })).toBeOnTheScreen();
    expect(screen.queryByTestId('camera')).toBeNull();
    expect(device.request).not.toHaveBeenCalled();
  });

  it('regresar a la app con la lectura en pausa no la rearma', async () => {
    const app = listenAppState();
    setDevicePermission(GRANTED);
    const { onScan } = await renderScanner();
    await frame('AZU-1');

    await app.go('background');
    await app.go('active');

    expect(nextButton()).toBeOnTheScreen();
    expect(frameHandler()).toBeUndefined();
    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it('cerrada deja de estar pendiente de los regresos a la app', async () => {
    const app = listenAppState();
    const device = setDevicePermission(BLOCKED);
    await renderScanner();
    expect(app.listeners.size).toBe(1);

    await screen.unmount();
    await app.go('active');

    expect(app.listeners.size).toBe(0);
    expect(device.query).not.toHaveBeenCalled();
  });

  it('si la cámara no arranca, lo dice y deja de intentarlo', async () => {
    await renderScanner();

    await fireEvent(screen.getByTestId('camera'), 'mountError', { message: 'sin cámara' });

    expect(screen.getByText('La cámara no está disponible')).toBeOnTheScreen();
    expect(screen.queryByTestId('camera')).toBeNull();
  });

  it('cancelar la cierra sin entregar nada', async () => {
    const { onScan, onClose } = await renderScanner();

    await fireEvent.press(screen.getByRole('button', { name: 'Listo' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onScan).not.toHaveBeenCalled();
  });

  it('en pausa también se puede cerrar con «Listo»', async () => {
    const { onScan, onClose } = await renderScanner();
    await frame('AZU-1');

    await fireEvent.press(screen.getByRole('button', { name: 'Listo' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it('al cerrarla y abrirla de nuevo, el mismo código vuelve a leerse', async () => {
    const onScan = jest.fn();
    const scanner = (visible: boolean) => (
      <CameraScanner
        onClose={jest.fn()}
        onScan={onScan}
        testID="camera"
        title="Escanear código"
        visible={visible}
      />
    );
    const view = await render(scanner(true));
    await frame('AZU-1');

    await view.rerender(scanner(false));
    expect(screen.queryByTestId('camera')).toBeNull();
    await view.rerender(scanner(true));
    // Abrirla de nuevo es pedir otra lectura: no arranca en pausa.
    expect(nextButton()).toBeNull();
    await frame('AZU-1');

    expect(onScan).toHaveBeenCalledTimes(2);
  });
});
