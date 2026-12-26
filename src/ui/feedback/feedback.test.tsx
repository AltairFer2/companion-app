import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Button } from '../actions/Button';
import {
  hideKeyboard,
  KEYBOARD_TOP,
  KEYBOARD_WINDOW_HEIGHT,
  showKeyboard,
} from '../testing/keyboard';
import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH, setWindowWidth } from '../testing/window';
import { Text } from '../typography/Text';
import { Banner } from './Banner';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { EmptyState, ErrorState, LoadingState } from './states';
import { DEFAULT_TOAST_DURATION_MS, ToastProvider, useToast } from './Toast';

// Un dispositivo con barra de estado arriba y barra de navegación abajo.
const mockInsets = { top: 24, bottom: 48, left: 0, right: 0 };

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => mockInsets,
}));

describe('Modal', () => {
  /** El recuadro de la ventana: lo que el lector de pantalla trata como modal. */
  function panel() {
    let node = screen.getByText('Contenido').parent;
    while (node && node.props.accessibilityViewIsModal !== true) {
      node = node.parent;
    }
    return node;
  }

  const renderModal = () =>
    render(
      <Modal footer={<Text>Pie</Text>} onClose={jest.fn()} title="Detalle" visible>
        <Text>Contenido</Text>
      </Modal>,
    );

  it('pegada abajo, en teléfono, reserva por dentro la barra de navegación del sistema', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderModal();

    expect(panel()).toHaveStyle({ paddingBottom: mockInsets.bottom });
    expect(panel()).not.toHaveStyle({ marginBottom: mockInsets.bottom });
  });

  it('centrada, en pantalla ancha, esquiva la barra por fuera y no deja una franja vacía bajo el pie', async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
    await renderModal();

    expect(panel()).toHaveStyle({ marginBottom: mockInsets.bottom });
    expect(panel()).not.toHaveStyle({ paddingBottom: mockInsets.bottom });
  });

  describe('con el teclado en pantalla de Android', () => {
    /** Lo que envuelve a toda la ventana y se encoge con el teclado. */
    function frame() {
      let node = panel();
      while (node && typeof node.props.onLayout !== 'function') {
        node = node.parent;
      }
      return node!;
    }

    beforeEach(async () => {
      await setWindowWidth(COMPACT_TEST_WIDTH);
      await renderModal();
      await fireEvent(frame(), 'layout', {
        persist: jest.fn(),
        nativeEvent: { layout: { x: 0, y: 0, width: 601, height: KEYBOARD_WINDOW_HEIGHT } },
      });
    });

    it('el recuadro sube y su borde útil queda justo sobre el teclado', async () => {
      await showKeyboard();

      // Lo que sube la ventana, más la barra que el recuadro ya reservaba por dentro.
      expect(frame()).toHaveStyle({
        paddingBottom: KEYBOARD_WINDOW_HEIGHT - KEYBOARD_TOP - mockInsets.bottom,
      });
      expect(panel()).toHaveStyle({ paddingBottom: mockInsets.bottom });
    });

    it('al ocultarlo, vuelve a su lugar', async () => {
      await showKeyboard();
      await hideKeyboard();

      expect(frame()).toHaveStyle({ paddingBottom: 0 });
    });
  });

  it('no dibuja nada mientras está oculta', async () => {
    await render(
      <Modal onClose={jest.fn()} title="Detalle" visible={false}>
        <Text>Contenido</Text>
      </Modal>,
    );

    expect(screen.queryByText('Contenido')).toBeNull();
  });

  it('muestra título, contenido y pie', async () => {
    await render(
      <Modal footer={<Text>Pie</Text>} onClose={jest.fn()} title="Detalle" visible>
        <Text>Contenido</Text>
      </Modal>,
    );

    expect(screen.getByRole('heading', { name: 'Detalle' })).toBeOnTheScreen();
    expect(screen.getByText('Contenido')).toBeOnTheScreen();
    expect(screen.getByText('Pie')).toBeOnTheScreen();
  });

  it('se cierra con el botón de cerrar', async () => {
    const onClose = jest.fn();
    await render(
      <Modal onClose={onClose} title="Detalle" visible>
        <Text>Contenido</Text>
      </Modal>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('se cierra con el botón «atrás» de Android', async () => {
    const onClose = jest.fn();
    await render(
      <Modal onClose={onClose} testID="modal" title="Detalle" visible>
        <Text>Contenido</Text>
      </Modal>,
    );

    await fireEvent(screen.getByTestId('modal'), 'requestClose');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sin onClose no ofrece cerrarla', async () => {
    await render(
      <Modal title="Procesando" visible>
        <Text>Contenido</Text>
      </Modal>,
    );

    expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
  });
});

describe('ConfirmDialog', () => {
  it('pregunta y avisa cuál botón se eligió', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(
      <ConfirmDialog
        message="Dejará de aparecer en las listas."
        onCancel={onCancel}
        onConfirm={onConfirm}
        title="¿Inactivar el producto?"
        tone="danger"
        visible
      />,
    );

    expect(screen.getByText('Dejará de aparecer en las listas.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('sin onCancel es un aviso que solo se puede aceptar', async () => {
    const onConfirm = jest.fn();
    await render(
      <ConfirmDialog
        message="Puedes seguir trabajando."
        onConfirm={onConfirm}
        title="Sin conexión"
        visible
      />,
    );

    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Aceptar' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('usa los textos de los botones que se le pasan', async () => {
    await render(
      <ConfirmDialog
        cancelLabel="Volver"
        confirmLabel="Inactivar"
        message="Mensaje"
        onCancel={jest.fn()}
        onConfirm={jest.fn()}
        title="Título"
        visible
      />,
    );

    expect(screen.getByRole('button', { name: 'Inactivar' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Volver' })).toBeOnTheScreen();
  });

  it('mientras confirma bloquea los botones y no se puede cerrar', async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(
      <ConfirmDialog
        loading
        message="Mensaje"
        onCancel={onCancel}
        onConfirm={onConfirm}
        title="Título"
        visible
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeBusy();
    expect(screen.queryByRole('button', { name: 'Cerrar' })).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('Banner', () => {
  it('muestra título y mensaje', async () => {
    await render(
      <Banner message="Los precios incluyen impuestos." title="Aviso" testID="banner" />,
    );

    expect(screen.getByText('Aviso')).toBeOnTheScreen();
    expect(screen.getByText('Los precios incluyen impuestos.')).toBeOnTheScreen();
    expect(screen.getByTestId('banner')).toHaveProp('role', 'status');
  });

  it.each(['warning', 'danger'] as const)('en tono %s interrumpe como alerta', async (tone) => {
    await render(<Banner message="Sin conexión" testID="banner" tone={tone} />);

    expect(screen.getByTestId('banner')).toHaveProp('role', 'alert');
    expect(screen.getByTestId('banner')).toHaveProp('accessibilityLiveRegion', 'assertive');
  });

  it('ofrece la acción y el descarte solo cuando se pasan', async () => {
    const onAction = jest.fn();
    const onDismiss = jest.fn();
    const { rerender } = await render(<Banner message="No se pudo guardar" tone="danger" />);
    expect(screen.queryByRole('button')).toBeNull();

    await rerender(
      <Banner
        actionLabel="Reintentar"
        message="No se pudo guardar"
        onAction={onAction}
        onDismiss={onDismiss}
        tone="danger"
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar aviso' }));

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

function ToastTrigger({ durationMs }: { durationMs?: number }) {
  const { showToast, hideToast } = useToast();
  return (
    <>
      <Button
        label="Cobrar"
        onPress={() => showToast({ message: 'Venta cobrada', tone: 'success', placement: 'top' })}
      />
      <Button
        label="Guardar"
        onPress={() => showToast({ message: 'Producto guardado', tone: 'success', durationMs })}
      />
      <Button label="Fallar" onPress={() => showToast({ message: 'No se pudo guardar' })} />
      <Button label="Ocultar" onPress={hideToast} />
    </>
  );
}

describe('Toast', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('muestra el aviso y lo oculta al vencer su duración', async () => {
    await render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByText('Producto guardado')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS - 1);
    });
    expect(screen.getByText('Producto guardado')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Producto guardado')).toBeNull();
  });

  it('aparece abajo, sin meterse bajo la barra de navegación del sistema', async () => {
    await render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByTestId('toast-area')).toHaveStyle({ paddingBottom: mockInsets.bottom });
    expect(screen.getByTestId('toast-area')).not.toHaveStyle({ paddingTop: mockInsets.top });
  });

  it('si se le pide arriba, va arriba, bajo la barra de estado, y se oculta igual', async () => {
    await render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Cobrar' }));

    expect(screen.getByText('Venta cobrada')).toBeOnTheScreen();
    expect(screen.getByTestId('toast-area')).toHaveStyle({ paddingTop: mockInsets.top });
    expect(screen.getByTestId('toast-area')).not.toHaveStyle({ paddingBottom: mockInsets.bottom });

    await act(async () => {
      jest.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS);
    });
    expect(screen.queryByText('Venta cobrada')).toBeNull();
  });

  it('el lugar es de cada aviso: el siguiente vuelve abajo si no pide otra cosa', async () => {
    await render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Cobrar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByTestId('toast-area')).toHaveStyle({ paddingBottom: mockInsets.bottom });
    expect(screen.getByTestId('toast-area')).not.toHaveStyle({ paddingTop: mockInsets.top });
  });

  it('respeta la duración que se le pide', async () => {
    await render(
      <ToastProvider>
        <ToastTrigger durationMs={500} />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    expect(screen.queryByText('Producto guardado')).toBeNull();
  });

  it('un aviso nuevo reemplaza al anterior y reinicia el tiempo', async () => {
    await render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await act(async () => {
      jest.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS - 1);
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Fallar' }));
    await act(async () => {
      jest.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS - 1);
    });

    expect(screen.queryByText('Producto guardado')).toBeNull();
    expect(screen.getByText('No se pudo guardar')).toBeOnTheScreen();
  });

  it('se puede descartar a mano y desde el código', async () => {
    await render(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar aviso' }));
    expect(screen.queryByText('Producto guardado')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Ocultar' }));
    expect(screen.queryByText('Producto guardado')).toBeNull();
  });

  it('cancela su temporizador al desmontar', async () => {
    const durationMs = 12_345;
    const setTimeoutSpy = jest.spyOn(globalThis, 'setTimeout');
    const clearTimeoutSpy = jest.spyOn(globalThis, 'clearTimeout');
    const { unmount } = await render(
      <ToastProvider>
        <ToastTrigger durationMs={durationMs} />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    const toastCall = setTimeoutSpy.mock.calls.findIndex(([, delay]) => delay === durationMs);
    const toastTimer = setTimeoutSpy.mock.results[toastCall]?.value;

    await unmount();

    expect(toastCall).toBeGreaterThanOrEqual(0);
    expect(clearTimeoutSpy).toHaveBeenCalledWith(toastTimer);
  });

  it('useToast falla con un mensaje claro fuera del proveedor', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(render(<ToastTrigger />)).rejects.toThrow(
      'useToast debe usarse dentro de <ToastProvider>.',
    );

    consoleError.mockRestore();
  });
});

describe('EmptyState', () => {
  it('muestra título, descripción y acción', async () => {
    const onAction = jest.fn();
    await render(
      <EmptyState
        actionLabel="Agregar producto"
        description="Agrega el primero."
        onAction={onAction}
        title="Aún no hay productos"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Aún no hay productos' })).toBeOnTheScreen();
    expect(screen.getByText('Agrega el primero.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Agregar producto' }));

    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('sin acción no muestra botón', async () => {
    await render(<EmptyState title="Sin resultados" />);

    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('LoadingState', () => {
  it('anuncia que está cargando con el texto por omisión', async () => {
    await render(<LoadingState testID="loading" />);

    expect(screen.getByText('Cargando…')).toBeOnTheScreen();
    expect(screen.getByTestId('loading')).toHaveProp('accessibilityState', { busy: true });
    expect(screen.getByTestId('loading')).toHaveProp('accessibilityLabel', 'Cargando…');
  });

  it('acepta un texto propio', async () => {
    await render(<LoadingState label="Cargando productos…" />);

    expect(screen.getByText('Cargando productos…')).toBeOnTheScreen();
  });
});

describe('ErrorState', () => {
  it('muestra el mensaje como alerta y permite reintentar', async () => {
    const onRetry = jest.fn();
    await render(
      <ErrorState message="No pudimos cargar los productos." onRetry={onRetry} testID="error" />,
    );

    expect(screen.getByRole('heading', { name: 'Algo salió mal' })).toBeOnTheScreen();
    expect(screen.getByText('No pudimos cargar los productos.')).toBeOnTheScreen();
    expect(screen.getByTestId('error')).toHaveProp('role', 'alert');
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('sin onRetry no ofrece reintentar', async () => {
    await render(<ErrorState message="Sin permiso." title="No disponible" />);

    expect(screen.getByRole('heading', { name: 'No disponible' })).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
