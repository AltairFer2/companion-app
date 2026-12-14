/**
 * Clases que comparten todos los controles que se pueden presionar.
 *
 * Las transiciones y animaciones llevan el prefijo `web:`: en el navegador las
 * hace CSS, y en Android no se usan las de NativeWind (ver
 * docs/dependencias.md).
 */

/** Contorno que solo aparece al navegar con el teclado. */
export const FOCUS_RING_CLASS =
  'web:outline-none web:focus-visible:outline web:focus-visible:outline-2 web:focus-visible:outline-offset-2 web:focus-visible:outline-primary';

/** Suaviza los cambios de color, sombra y tamaño al pasar el cursor o presionar. */
export const PRESS_TRANSITION_CLASS = 'web:transition web:duration-150 web:ease-out';

/** El control se encoge apenas mientras está presionado. */
export const PRESS_SCALE_CLASS = 'web:active:scale-[0.97]';

/** Lo que lleva un botón o una fila presionable: foco, transición y presión. */
export const PRESSABLE_CLASS = `${FOCUS_RING_CLASS} ${PRESS_TRANSITION_CLASS}`;
