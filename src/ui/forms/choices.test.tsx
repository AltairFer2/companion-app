import { fireEvent, render, screen } from '@testing-library/react-native';

import { IconPicker, PROFILE_ICONS } from './IconPicker';
import { SegmentedControl } from './SegmentedControl';

const VIEW_OPTIONS = [
  { value: 'list', label: 'Lista', icon: 'view-list' },
  { value: 'grid', label: 'Mosaico', icon: 'view-grid' },
] as const;

describe('SegmentedControl', () => {
  it('es un grupo de opciones excluyentes con la elegida marcada', async () => {
    await render(
      <SegmentedControl
        label="Vista"
        onChange={jest.fn()}
        options={VIEW_OPTIONS}
        testID="view"
        value="grid"
      />,
    );

    expect(screen.getByTestId('view')).toHaveProp('role', 'radiogroup');
    expect(screen.getByTestId('view')).toHaveProp('accessibilityLabel', 'Vista');
    expect(screen.getByRole('radio', { name: 'Mosaico' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Lista' })).not.toBeChecked();
  });

  it('avisa qué opción se eligió', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl label="Vista" onChange={onChange} options={VIEW_OPTIONS} value="grid" />,
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Lista' }));

    expect(onChange).toHaveBeenCalledWith('list');
  });

  it('deshabilitado no responde', async () => {
    const onChange = jest.fn();
    await render(
      <SegmentedControl
        disabled
        label="Vista"
        onChange={onChange}
        options={VIEW_OPTIONS}
        value="grid"
      />,
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Lista' }));

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('IconPicker', () => {
  it('ofrece los iconos de perfil con nombre legible', async () => {
    await render(<IconPicker label="Icono de perfil" onChange={jest.fn()} value={null} />);

    expect(screen.getByText('Icono de perfil')).toBeOnTheScreen();
    expect(screen.getAllByRole('radio')).toHaveLength(PROFILE_ICONS.length);
    expect(screen.getByRole('radio', { name: 'Tienda' })).not.toBeChecked();
  });

  it('marca el icono elegido y avisa al elegir otro', async () => {
    const onChange = jest.fn();
    await render(<IconPicker label="Icono de perfil" onChange={onChange} value="storefront" />);
    expect(screen.getByRole('radio', { name: 'Tienda' })).toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: 'Café' }));

    expect(onChange).toHaveBeenCalledWith('coffee');
  });

  it('con opciones propias dibuja solo esas y nombra las que no conoce', async () => {
    await render(
      <IconPicker
        label="Icono"
        onChange={jest.fn()}
        options={['star', 'bell-outline']}
        value={null}
      />,
    );

    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'Estrella' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'bell outline' })).toBeOnTheScreen();
  });

  it('muestra su error y deshabilitado no responde', async () => {
    const onChange = jest.fn();
    await render(
      <IconPicker
        disabled
        error="Elige un icono."
        label="Icono de perfil"
        onChange={onChange}
        value={null}
      />,
    );

    await fireEvent.press(screen.getByRole('radio', { name: 'Tienda' }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Elige un icono.')).toBeOnTheScreen();
  });
});
