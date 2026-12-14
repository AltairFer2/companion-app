import { fireEvent, render, screen } from '@testing-library/react-native';

import { Select } from './Select';

const OPTIONS = [
  { value: 'papeleria', label: 'Papelería' },
  { value: 'ferreteria', label: 'Ferretería' },
  { value: 'abarrotes', label: 'Abarrotes' },
];

describe('Select', () => {
  it('muestra el texto de ejemplo cuando no hay valor y no abre la lista', async () => {
    await render(<Select label="Categoría" onChange={jest.fn()} options={OPTIONS} value={null} />);

    expect(screen.getByText('Selecciona una opción')).toBeOnTheScreen();
    expect(screen.getByRole('combobox', { name: 'Categoría' })).toBeCollapsed();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('muestra la etiqueta de la opción elegida', async () => {
    await render(
      <Select label="Categoría" onChange={jest.fn()} options={OPTIONS} value="ferreteria" />,
    );

    expect(screen.getByRole('combobox', { name: 'Categoría' })).toHaveAccessibilityValue({
      text: 'Ferretería',
    });
  });

  it('abre la lista, entrega la opción elegida y se cierra', async () => {
    const onChange = jest.fn();
    await render(<Select label="Categoría" onChange={onChange} options={OPTIONS} value={null} />);

    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría' }));
    expect(screen.getAllByRole('radio')).toHaveLength(OPTIONS.length);

    await fireEvent.press(screen.getByRole('radio', { name: 'Abarrotes' }));

    expect(onChange).toHaveBeenCalledWith('abarrotes');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('marca la opción elegida dentro de la lista', async () => {
    await render(
      <Select label="Categoría" onChange={jest.fn()} options={OPTIONS} value="papeleria" />,
    );

    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría' }));

    expect(screen.getByRole('radio', { name: 'Papelería' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Abarrotes' })).not.toBeChecked();
  });

  it('se cierra sin cambiar el valor con el botón de cerrar', async () => {
    const onChange = jest.fn();
    await render(<Select label="Categoría" onChange={onChange} options={OPTIONS} value={null} />);

    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('con clearable permite quitar la selección', async () => {
    const onChange = jest.fn();
    await render(
      <Select
        clearable
        label="Categoría"
        onChange={onChange}
        options={OPTIONS}
        value="abarrotes"
      />,
    );

    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Sin selección' }));

    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('con searchable filtra sin distinguir acentos ni mayúsculas', async () => {
    await render(
      <Select label="Categoría" onChange={jest.fn()} options={OPTIONS} searchable value={null} />,
    );
    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría' }));

    await fireEvent.changeText(screen.getByLabelText('Buscar opción'), 'FERRETERIA');

    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { name: 'Ferretería' })).toBeOnTheScreen();
  });

  it('avisa cuando la búsqueda no encuentra opciones y la reinicia al cerrar', async () => {
    await render(
      <Select label="Categoría" onChange={jest.fn()} options={OPTIONS} searchable value={null} />,
    );
    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría' }));

    await fireEvent.changeText(screen.getByLabelText('Buscar opción'), 'zapatos');
    expect(screen.getByText('No hay opciones')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    await fireEvent.press(screen.getByRole('combobox', { name: 'Categoría' }));

    expect(screen.getAllByRole('radio')).toHaveLength(OPTIONS.length);
  });

  it('muestra el error y marca el campo obligatorio', async () => {
    await render(
      <Select
        error="Elige una categoría"
        label="Categoría"
        onChange={jest.fn()}
        options={OPTIONS}
        required
        value={null}
      />,
    );

    expect(screen.getByRole('combobox', { name: 'Categoría (obligatorio)' })).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toHaveTextContent('Elige una categoría');
  });

  it('deshabilitado no abre la lista', async () => {
    await render(
      <Select disabled label="Categoría" onChange={jest.fn()} options={OPTIONS} value={null} />,
    );
    const trigger = screen.getByRole('combobox', { name: 'Categoría' });

    await fireEvent.press(trigger);

    expect(trigger).toBeDisabled();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('acepta valores numéricos', async () => {
    const onChange = jest.fn();
    await render(
      <Select
        label="Impuesto"
        onChange={onChange}
        options={[
          { value: 0, label: 'Exento' },
          { value: 16, label: 'IVA 16 %' },
        ]}
        value={0}
      />,
    );

    await fireEvent.press(screen.getByRole('combobox', { name: 'Impuesto' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'IVA 16 %' }));

    expect(onChange).toHaveBeenCalledWith(16);
  });
});
