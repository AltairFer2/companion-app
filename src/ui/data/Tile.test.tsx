import { fireEvent, render, screen } from '@testing-library/react-native';

import { ChipGroup } from '../forms/ChipGroup';
import { Tile, TILE_COLOR_COUNT, TileGrid, tileColorFor, tilesPerRow } from './Tile';

const IMAGE_URL = 'https://api.example.test/media/cuaderno.png';

describe('Tile', () => {
  it('muestra nombre y precio, y se anuncia con los dos', async () => {
    const onPress = jest.fn();
    await render(
      <Tile
        colorSeed="Cuadernos"
        icon="notebook"
        onPress={onPress}
        subtitle="$45.50"
        title="Cuaderno profesional"
      />,
    );

    const tile = screen.getByRole('button', { name: 'Cuaderno profesional, $45.50' });
    expect(screen.getByText('Cuaderno profesional')).toBeOnTheScreen();
    expect(screen.getByText('$45.50')).toBeOnTheScreen();
    await fireEvent.press(tile);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('muestra el detalle bajo el título y lo anuncia', async () => {
    await render(
      <Tile
        colorSeed="Cuadernos"
        detail="Profesional · Francés"
        icon="notebook"
        onPress={jest.fn()}
        subtitle="$45.50"
        title="Cuaderno"
      />,
    );

    expect(screen.getByText('Profesional · Francés')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Cuaderno, Profesional · Francés, $45.50' }),
    ).toBeOnTheScreen();
  });

  it('muestra la marca sobre el título y la anuncia después del nombre', async () => {
    await render(
      <Tile
        colorSeed="Escritura"
        detail="Negro · Azul"
        icon="pen"
        onPress={jest.fn()}
        overline="Bic"
        subtitle="$8.00"
        title="Bolígrafo"
      />,
    );

    expect(screen.getByText('Bic')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Bolígrafo, Bic, Negro · Azul, $8.00' }),
    ).toBeOnTheScreen();
  });

  it('su segunda acción tiene su propio botón y no dispara la principal', async () => {
    const onPress = jest.fn();
    const onView = jest.fn();
    await render(
      <Tile
        accessibilityLabel="Agregar Cuaderno"
        action={{ icon: 'information-outline', label: 'Ver Cuaderno', onPress: onView }}
        colorSeed="Cuadernos"
        icon="notebook"
        onPress={onPress}
        title="Cuaderno"
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Ver Cuaderno' }));
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Agregar Cuaderno' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it('con una cuenta la muestra en su esquina y la anuncia al final', async () => {
    await render(
      <Tile
        badge="3"
        colorSeed="Cuadernos"
        icon="notebook"
        onPress={jest.fn()}
        subtitle="$45.50"
        title="Cuaderno"
      />,
    );

    expect(screen.getByText('3')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Cuaderno, $45.50, 3' })).toBeOnTheScreen();
  });

  it('sin cuenta no dibuja nada de más ni cambia lo que anuncia', async () => {
    await render(
      <Tile colorSeed="x" icon="notebook" onPress={jest.fn()} subtitle="$45.50" title="Cuaderno" />,
    );

    expect(screen.getByRole('button', { name: 'Cuaderno, $45.50' })).toBeOnTheScreen();
    expect(screen.queryByText('3')).toBeNull();
  });

  it('la cuenta es parte del mosaico: tocarla dispara la acción principal, no la segunda', async () => {
    const onPress = jest.fn();
    const onView = jest.fn();
    await render(
      <Tile
        action={{ icon: 'information-outline', label: 'Ver Cuaderno', onPress: onView }}
        badge="1.5"
        colorSeed="Cuadernos"
        icon="notebook"
        onPress={onPress}
        title="Cuaderno"
      />,
    );

    await fireEvent.press(screen.getByText('1.5'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onView).not.toHaveBeenCalled();
  });

  it('sin segunda acción es un solo botón', async () => {
    await render(<Tile colorSeed="x" icon="notebook" onPress={jest.fn()} title="A" />);

    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('con foto la muestra; sin foto no pide ninguna', async () => {
    const { rerender } = await render(
      <Tile colorSeed="x" icon="notebook" imageUrl={IMAGE_URL} onPress={jest.fn()} title="A" />,
    );
    expect(JSON.stringify(screen.toJSON())).toContain(IMAGE_URL);

    await rerender(<Tile colorSeed="x" icon="notebook" onPress={jest.fn()} title="A" />);
    expect(JSON.stringify(screen.toJSON())).not.toContain(IMAGE_URL);
  });

  it('el mismo grupo siempre da el mismo color, dentro de la paleta', () => {
    const color = tileColorFor('Cuadernos y libretas');

    expect(tileColorFor('Cuadernos y libretas')).toBe(color);
    expect(color).toBeGreaterThanOrEqual(0);
    expect(color).toBeLessThan(TILE_COLOR_COUNT);
    const spread = new Set(['Papel', 'Escritura', 'Arte', 'Oficina', 'Regalos'].map(tileColorFor));
    expect(spread.size).toBeGreaterThan(1);
  });
});

describe('TileGrid', () => {
  it('dibuja un mosaico por elemento', async () => {
    await render(
      <TileGrid
        accessibilityLabel="Productos"
        getKey={(name) => name}
        items={['Cuaderno', 'Pluma', 'Regla']}
        renderTile={(name) => (
          <Tile colorSeed={name} icon="notebook" onPress={jest.fn()} title={name} />
        )}
      />,
    );

    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.getByLabelText('Productos')).toBeOnTheScreen();
  });

  it('reparte los mosaicos que caben en el ancho que le dejan', async () => {
    await render(
      <TileGrid
        accessibilityLabel="Productos"
        getKey={(name) => name}
        items={['Cuaderno', 'Pluma']}
        renderTile={(name) => (
          <Tile colorSeed={name} icon="notebook" onPress={jest.fn()} title={name} />
        )}
      />,
    );

    await fireEvent(screen.getByLabelText('Productos'), 'layout', {
      nativeEvent: { layout: { width: 1000, height: 300 } },
    });

    const items = screen.getByLabelText('Productos').children;
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item).toHaveStyle({ width: '20%' });
    }
  });

  it('nunca menos de dos por renglón, y más cuanto más ancho', () => {
    expect(tilesPerRow(320)).toBe(2);
    expect(tilesPerRow(650)).toBe(3);
    expect(tilesPerRow(1500)).toBe(7);
  });
});

describe('ChipGroup', () => {
  it('marca las elegidas y avisa cuál se tocó', async () => {
    const onToggle = jest.fn();
    await render(
      <ChipGroup
        label="Presentación"
        onToggle={onToggle}
        options={[
          { value: 'Profesional', label: 'Profesional' },
          { value: 'Raya', label: 'Raya' },
        ]}
        selected={['Raya']}
      />,
    );

    expect(screen.getByRole('checkbox', { name: 'Raya' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Profesional' })).not.toBeChecked();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Profesional' }));
    expect(onToggle).toHaveBeenCalledWith('Profesional');
  });

  it('en un solo renglón conserva todas sus fichas y lo que avisan', async () => {
    const onToggle = jest.fn();
    await render(
      <ChipGroup
        label="Categoría"
        onToggle={onToggle}
        options={[
          { value: '1', label: 'Papelería' },
          { value: '2', label: 'Regalos' },
        ]}
        selected={['2']}
        singleRow
        testID="chips"
      />,
    );

    expect(screen.getByTestId('chips-row')).toHaveProp('horizontal', true);
    expect(screen.getByRole('checkbox', { name: 'Regalos' })).toBeChecked();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Papelería' }));
    expect(onToggle).toHaveBeenCalledWith('1');
  });

  it('deshabilitado no responde', async () => {
    const onToggle = jest.fn();
    await render(
      <ChipGroup
        disabled
        label="Categoría"
        onToggle={onToggle}
        options={[{ value: '1', label: 'Papelería' }]}
        selected={[]}
      />,
    );

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Papelería' }));
    expect(onToggle).not.toHaveBeenCalled();
  });
});
