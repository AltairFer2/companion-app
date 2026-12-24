import { fireEvent, render, screen } from '@testing-library/react-native';

import { QuickAmounts } from './QuickAmounts';

const AMOUNTS = [
  { value: 116, label: 'Exacto' },
  { value: 120, label: '$120.00' },
  { value: 200, label: '$200.00' },
];

describe('QuickAmounts', () => {
  it('es un grupo con nombre que ofrece cada importe como botón', async () => {
    await render(
      <QuickAmounts amounts={AMOUNTS} label="Importes rápidos" onPick={jest.fn()} testID="quick" />,
    );

    expect(screen.getByTestId('quick')).toHaveProp('role', 'group');
    expect(screen.getByTestId('quick')).toHaveProp('accessibilityLabel', 'Importes rápidos');
    expect(screen.getAllByRole('button').map((button) => button.props.accessibilityLabel)).toEqual([
      'Exacto',
      '$120.00',
      '$200.00',
    ]);
  });

  it('entrega el importe del botón que se tocó', async () => {
    const onPick = jest.fn();
    await render(<QuickAmounts amounts={AMOUNTS} label="Importes rápidos" onPick={onPick} />);

    await fireEvent.press(screen.getByRole('button', { name: '$200.00' }));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(200);
  });

  it('deshabilitado no responde', async () => {
    const onPick = jest.fn();
    await render(
      <QuickAmounts amounts={AMOUNTS} disabled label="Importes rápidos" onPick={onPick} />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Exacto' }));

    expect(onPick).not.toHaveBeenCalled();
  });

  it('sin importes no dibuja nada', async () => {
    await render(
      <QuickAmounts amounts={[]} label="Importes rápidos" onPick={jest.fn()} testID="quick" />,
    );

    expect(screen.queryByTestId('quick')).toBeNull();
  });
});
