import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';

import { tailwindTheme } from '../testing/tailwindTheme';
import { Text } from '../typography/Text';
import { Checkbox } from './Checkbox';
import { FormField } from './FormField';
import { NumberField } from './NumberField';
import type { NumberFieldProps } from './NumberField';
import { SearchField } from './SearchField';
import { Switch } from './Switch';
import { TextField } from './TextField';

describe('FormField', () => {
  it('muestra etiqueta, control y ayuda', async () => {
    await render(
      <FormField helpText="Aparece en el ticket" label="Nombre">
        <Text>control</Text>
      </FormField>,
    );

    expect(screen.getByText('Nombre')).toBeOnTheScreen();
    expect(screen.getByText('control')).toBeOnTheScreen();
    expect(screen.getByText('Aparece en el ticket')).toBeOnTheScreen();
  });

  it('el error sustituye a la ayuda y se anuncia como alerta', async () => {
    await render(
      <FormField error="Escribe el nombre" helpText="Aparece en el ticket" label="Nombre" required>
        <Text>control</Text>
      </FormField>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Escribe el nombre');
    expect(screen.queryByText('Aparece en el ticket')).toBeNull();
    expect(screen.getByLabelText('obligatorio')).toBeOnTheScreen();
  });
});

describe('TextField', () => {
  it('de varias líneas tiene un recuadro bajo, o alto para textos largos', async () => {
    // Estas pruebas no convierten las clases en estilos: la medida se busca en el
    // tema, donde una clase que no exista no haría nada.
    const minHeight = (label: string) => {
      const [, step] =
        /(?:^| )min-h-(\S+)/.exec(String(screen.getByLabelText(label).props.className)) ?? [];
      return step && tailwindTheme.spacing[step];
    };
    await render(
      <>
        <TextField label="Notas" multiline onChangeText={jest.fn()} value="" />
        <TextField label="Plantilla" multiline onChangeText={jest.fn()} tall value="" />
        <TextField label="Nombre" onChangeText={jest.fn()} tall value="" />
      </>,
    );

    expect(minHeight('Notas')).toBe('64px');
    expect(minHeight('Plantilla')).toBe('224px');
    expect(minHeight('Nombre')).toBeUndefined();
  });

  it('se nombra con su etiqueta y entrega lo que se escribe', async () => {
    const onChangeText = jest.fn();
    await render(<TextField label="Nombre" onChangeText={onChangeText} value="" />);

    await fireEvent.changeText(screen.getByLabelText('Nombre'), 'Cuaderno');

    expect(onChangeText).toHaveBeenCalledWith('Cuaderno');
  });

  it('marca el campo obligatorio y lee el error como pista', async () => {
    await render(
      <TextField
        error="Escribe el nombre"
        label="Nombre"
        onChangeText={jest.fn()}
        required
        value=""
      />,
    );

    const input = screen.getByLabelText('Nombre (obligatorio)');
    expect(input).toHaveProp('accessibilityHint', 'Escribe el nombre');
    expect(screen.getByRole('alert')).toBeOnTheScreen();
  });

  it('deshabilitado no se puede editar', async () => {
    await render(<TextField disabled label="Nombre" onChangeText={jest.fn()} value="Fijo" />);

    expect(screen.getByDisplayValue('Fijo')).toHaveProp('editable', false);
  });

  it('ajusta el teclado al tipo de dato', async () => {
    await render(
      <>
        <TextField label="Correo" onChangeText={jest.fn()} type="email" value="" />
        <TextField label="Contraseña" onChangeText={jest.fn()} type="password" value="" />
      </>,
    );

    expect(screen.getByLabelText('Correo')).toHaveProp('keyboardType', 'email-address');
    expect(screen.getByLabelText('Correo')).toHaveProp('autoCapitalize', 'none');
    expect(screen.getByLabelText('Contraseña')).toHaveProp('secureTextEntry', true);
  });

  it('avisa al perder el foco y al enviar', async () => {
    const onBlur = jest.fn();
    const onSubmit = jest.fn();
    await render(
      <TextField
        label="Nombre"
        onBlur={onBlur}
        onChangeText={jest.fn()}
        onSubmit={onSubmit}
        value=""
      />,
    );

    const input = screen.getByLabelText('Nombre');
    await fireEvent(input, 'focus');
    await fireEvent(input, 'blur');
    await fireEvent(input, 'submitEditing');

    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

type NumberHarnessProps = Omit<NumberFieldProps, 'label' | 'value' | 'onChangeValue'> & {
  initialValue?: number | null;
  onChangeValue?: (value: number | null) => void;
};

/** Campo controlado, como lo usaría un formulario real. */
function NumberHarness({ initialValue = null, onChangeValue, ...props }: NumberHarnessProps) {
  const [value, setValue] = useState<number | null>(initialValue);
  return (
    <>
      <NumberField
        {...props}
        label="Cantidad"
        onChangeValue={(next) => {
          setValue(next);
          onChangeValue?.(next);
        }}
        value={value}
      />
      <Text testID="value">{value === null ? 'null' : String(value)}</Text>
    </>
  );
}

describe('NumberField', () => {
  it('entrega un entero y descarta lo que no son dígitos', async () => {
    const onChangeValue = jest.fn();
    await render(<NumberHarness onChangeValue={onChangeValue} />);

    await fireEvent.changeText(screen.getByLabelText('Cantidad'), '12a.9');

    expect(onChangeValue).toHaveBeenLastCalledWith(12);
    expect(screen.getByLabelText('Cantidad')).toHaveDisplayValue('12');
    expect(screen.getByLabelText('Cantidad')).toHaveProp('keyboardType', 'number-pad');
  });

  it('acepta decimales con coma o punto y respeta el máximo de decimales', async () => {
    const onChangeValue = jest.fn();
    await render(<NumberHarness decimals={2} onChangeValue={onChangeValue} />);
    const input = screen.getByLabelText('Cantidad');

    await fireEvent.changeText(input, '12,5');
    expect(onChangeValue).toHaveBeenLastCalledWith(12.5);

    await fireEvent.changeText(input, '12.567');
    expect(onChangeValue).toHaveBeenLastCalledWith(12.56);
    expect(input).toHaveDisplayValue('12.56');
    expect(input).toHaveProp('keyboardType', 'decimal-pad');
  });

  it('conserva lo escrito a medias, como «12.», sin perder el valor', async () => {
    await render(<NumberHarness decimals={2} />);
    const input = screen.getByLabelText('Cantidad');

    await fireEvent.changeText(input, '12.');

    expect(input).toHaveDisplayValue('12.');
    expect(screen.getByTestId('value')).toHaveTextContent('12');
  });

  it('entrega null cuando el campo queda vacío', async () => {
    const onChangeValue = jest.fn();
    await render(<NumberHarness initialValue={5} onChangeValue={onChangeValue} />);

    await fireEvent.changeText(screen.getByLabelText('Cantidad'), '');

    expect(onChangeValue).toHaveBeenLastCalledWith(null);
  });

  it('al salir del campo rellena los decimales de un importe', async () => {
    await render(<NumberHarness decimals={2} initialValue={42.5} padDecimals prefix="$" />);
    const input = screen.getByLabelText('Cantidad');
    expect(input).toHaveDisplayValue('42.50');

    await fireEvent.changeText(input, '7.5');
    await fireEvent(input, 'blur');

    expect(input).toHaveDisplayValue('7.50');
    expect(screen.getByText('$')).toBeOnTheScreen();
  });

  it('al salir del campo ajusta el valor a los límites', async () => {
    const onChangeValue = jest.fn();
    await render(<NumberHarness max={100} min={1} onChangeValue={onChangeValue} suffix="pzas" />);
    const input = screen.getByLabelText('Cantidad');

    await fireEvent.changeText(input, '250');
    await fireEvent(input, 'blur');

    expect(onChangeValue).toHaveBeenLastCalledWith(100);
    expect(input).toHaveDisplayValue('100');
  });

  it('solo acepta negativos si se permite', async () => {
    const onChangeValue = jest.fn();
    await render(<NumberHarness allowNegative onChangeValue={onChangeValue} />);

    await fireEvent.changeText(screen.getByLabelText('Cantidad'), '-8');

    expect(onChangeValue).toHaveBeenLastCalledWith(-8);
  });

  it('muestra el valor nuevo cuando el dueño lo cambia por fuera', async () => {
    const { rerender } = await render(
      <NumberField label="Cantidad" onChangeValue={jest.fn()} value={3} />,
    );

    await rerender(<NumberField label="Cantidad" onChangeValue={jest.fn()} value={9} />);

    expect(screen.getByLabelText('Cantidad')).toHaveDisplayValue('9');
  });

  it('muestra el error y deshabilita la edición', async () => {
    await render(
      <NumberField
        disabled
        error="Debe ser mayor que cero"
        label="Cantidad"
        onChangeValue={jest.fn()}
        value={0}
      />,
    );

    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(screen.getByLabelText('Cantidad')).toHaveProp('editable', false);
  });
});

describe('SearchField', () => {
  it('entrega lo escrito y avisa al enviar', async () => {
    const onChangeText = jest.fn();
    const onSubmit = jest.fn();
    await render(<SearchField onChangeText={onChangeText} onSubmit={onSubmit} value="" />);
    const input = screen.getByLabelText('Buscar');

    await fireEvent.changeText(input, 'cuaderno');
    await fireEvent(input, 'submitEditing');

    expect(onChangeText).toHaveBeenCalledWith('cuaderno');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('ofrece borrar la búsqueda solo cuando hay texto', async () => {
    const onChangeText = jest.fn();
    const { rerender } = await render(<SearchField onChangeText={onChangeText} value="" />);
    expect(screen.queryByRole('button', { name: 'Borrar búsqueda' })).toBeNull();

    await rerender(<SearchField onChangeText={onChangeText} value="lápiz" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar búsqueda' }));

    expect(onChangeText).toHaveBeenCalledWith('');
  });

  it('usa el texto de ejemplo como nombre cuando no se da otro', async () => {
    await render(<SearchField onChangeText={jest.fn()} placeholder="Buscar producto" value="" />);

    expect(screen.getByLabelText('Buscar producto')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Buscar producto')).toBeOnTheScreen();
  });

  it('deshabilitado no se puede editar ni borrar', async () => {
    await render(<SearchField disabled onChangeText={jest.fn()} value="lápiz" />);

    expect(screen.getByDisplayValue('lápiz')).toHaveProp('editable', false);
    expect(screen.queryByRole('button', { name: 'Borrar búsqueda' })).toBeNull();
  });
});

describe('Switch', () => {
  it('alterna su valor y anuncia su estado', async () => {
    const onValueChange = jest.fn();
    await render(
      <Switch
        helpText="Descuenta del inventario"
        label="Controlar existencia"
        onValueChange={onValueChange}
        value={false}
      />,
    );
    const control = screen.getByRole('switch', { name: 'Controlar existencia' });

    expect(control).not.toBeChecked();
    await fireEvent.press(control);

    expect(onValueChange).toHaveBeenCalledWith(true);
    expect(screen.getByText('Descuenta del inventario')).toBeOnTheScreen();
  });

  it('encendido se anuncia como marcado y deshabilitado no responde', async () => {
    const onValueChange = jest.fn();
    await render(
      <Switch disabled label="Controlar existencia" onValueChange={onValueChange} value />,
    );
    const control = screen.getByRole('switch', { name: 'Controlar existencia' });

    await fireEvent.press(control);

    expect(control).toBeChecked();
    expect(control).toBeDisabled();
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

describe('Checkbox', () => {
  it('alterna su valor y anuncia su estado', async () => {
    const onChange = jest.fn();
    await render(<Checkbox checked={false} label="Acepto" onChange={onChange} />);
    const control = screen.getByRole('checkbox', { name: 'Acepto' });

    expect(control).not.toBeChecked();
    await fireEvent.press(control);

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('muestra el error en lugar de la ayuda', async () => {
    await render(
      <Checkbox
        checked
        error="Marca la casilla"
        helpText="Necesario para continuar"
        label="Acepto"
        onChange={jest.fn()}
      />,
    );

    expect(screen.getByRole('checkbox', { name: 'Acepto' })).toBeChecked();
    expect(screen.getByText('Marca la casilla')).toBeOnTheScreen();
    expect(screen.queryByText('Necesario para continuar')).toBeNull();
  });

  it('deshabilitado no responde', async () => {
    const onChange = jest.fn();
    await render(<Checkbox checked={false} disabled label="Acepto" onChange={onChange} />);

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Acepto' }));

    expect(onChange).not.toHaveBeenCalled();
  });
});
