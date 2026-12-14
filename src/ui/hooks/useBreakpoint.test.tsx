import { renderHook } from '@testing-library/react-native';

import { tailwindTheme } from '../testing/tailwindTheme';
import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH, setWindowWidth } from '../testing/window';
import { EXPANDED_MIN_WIDTH, useBreakpoint } from './useBreakpoint';

describe('useBreakpoint', () => {
  it('es compacto justo por debajo del punto de quiebre', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);

    const { result } = await renderHook(() => useBreakpoint());

    expect(result.current).toBe('compact');
  });

  it('es expandido desde el punto de quiebre', async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);

    const { result } = await renderHook(() => useBreakpoint());

    expect(result.current).toBe('expanded');
  });

  it('se actualiza cuando cambia el ancho de la ventana', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    const { result } = await renderHook(() => useBreakpoint());

    await setWindowWidth(EXPANDED_TEST_WIDTH);

    expect(result.current).toBe('expanded');
  });

  it('usa el mismo punto de quiebre que Tailwind', () => {
    expect(tailwindTheme.screens.expanded).toBe(`${EXPANDED_MIN_WIDTH}px`);
  });
});
