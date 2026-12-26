import { act } from '@testing-library/react-native';
import { DeviceEventEmitter } from 'react-native';

/** La SM-T220 en vertical, en dp: el teclado empieza donde termina lo visible. */
export const KEYBOARD_WINDOW_HEIGHT = 1007;
export const KEYBOARD_TOP = 675;
/** Como lo informa React Native: sin la barra de navegación, que el teclado también cubre. */
export const KEYBOARD_HEIGHT = 284;

const emit = (event: 'keyboardDidShow' | 'keyboardDidHide', screenY: number, height: number) =>
  act(async () => {
    DeviceEventEmitter.emit(event, {
      duration: 0,
      endCoordinates: { screenX: 0, screenY, width: 601, height },
    });
  });

/** Abre el teclado en pantalla simulado. */
export const showKeyboard = () => emit('keyboardDidShow', KEYBOARD_TOP, KEYBOARD_HEIGHT);

/** Lo oculta. */
export const hideKeyboard = () => emit('keyboardDidHide', KEYBOARD_WINDOW_HEIGHT, 0);
