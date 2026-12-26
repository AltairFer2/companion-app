import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/**
 * Alto del teclado en pantalla, sin contar la barra de navegación del sistema;
 * 0 si está oculto. Android dibuja la app de borde a borde y no la encoge al
 * abrirlo: quien tenga campos abajo reserva ese alto para que no queden tapados.
 * En web y escritorio siempre es 0.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', (event) => setHeight(event.endCoordinates.height)),
      Keyboard.addListener('keyboardDidHide', () => setHeight(0)),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);

  return height;
}
