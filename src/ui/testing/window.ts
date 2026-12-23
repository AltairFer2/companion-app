import { act } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import { ASIDE_MIN_WIDTH, EXPANDED_MIN_WIDTH } from '../hooks/useBreakpoint';

const TEST_WINDOW_HEIGHT = 900;

export const COMPACT_TEST_WIDTH = EXPANDED_MIN_WIDTH - 1;
export const EXPANDED_TEST_WIDTH = EXPANDED_MIN_WIDTH;
/** Expandido con lugar para un panel lateral. */
export const WIDE_TEST_WIDTH = ASIDE_MIN_WIDTH;

/** Cambia el ancho de la ventana simulada. Sirve antes y después de renderizar. */
export async function setWindowWidth(width: number): Promise<void> {
  const metrics = { width, height: TEST_WINDOW_HEIGHT, scale: 1, fontScale: 1 };
  await act(async () => {
    Dimensions.set({ window: metrics, screen: metrics });
  });
}
