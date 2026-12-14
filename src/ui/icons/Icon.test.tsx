import { render, screen } from '@testing-library/react-native';

import { Icon } from './Icon';

describe('Icon', () => {
  it('sin nombre accesible es decorativo y queda oculto al lector de pantalla', async () => {
    await render(<Icon name="printer" testID="icon" />);

    const icon = screen.getByTestId('icon', { includeHiddenElements: true });
    expect(icon).toHaveProp('importantForAccessibility', 'no');
    expect(icon).toHaveProp('accessible', false);
    expect(screen.queryByTestId('icon')).toBeNull();
  });

  it('con nombre accesible se anuncia como imagen', async () => {
    await render(<Icon accessibilityLabel="Impresora" name="printer" />);

    expect(screen.getByRole('img', { name: 'Impresora' })).toBeOnTheScreen();
  });
});
