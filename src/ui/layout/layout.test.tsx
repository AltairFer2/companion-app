import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { AppShell } from '../shell/AppShell';
import { hideKeyboard, KEYBOARD_HEIGHT, showKeyboard } from '../testing/keyboard';
import { Text } from '../typography/Text';
import { Card } from './Card';
import { Columns } from './Columns';
import { Divider } from './Divider';
import { Screen } from './Screen';
import { ScrollArea } from './ScrollArea';
import { Row, Stack } from './Stack';
import { Tabs } from './Tabs';

const mockInsets = { top: 24, bottom: 16, left: 0, right: 0 };

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => mockInsets,
}));

describe('Stack y Row', () => {
  it('dibujan a sus hijos', async () => {
    await render(
      <Stack gap="md" testID="stack">
        <Row gap="sm" testID="row" wrap>
          <Text>Uno</Text>
          <Text>Dos</Text>
        </Row>
      </Stack>,
    );

    expect(screen.getByTestId('stack')).toContainElement(screen.getByTestId('row'));
    expect(screen.getByTestId('row')).toContainElement(screen.getByText('Dos'));
  });
});

describe('Columns', () => {
  it('envuelve cada hijo en su propia columna y omite los vacíos', async () => {
    await render(
      <Columns testID="columns">
        <Text>Nombre</Text>
        {null}
        <Text>Precio</Text>
      </Columns>,
    );

    const columns = screen.getByTestId('columns');
    expect(columns.children).toHaveLength(2);
    expect(columns).toContainElement(screen.getByText('Nombre'));
    expect(columns).toContainElement(screen.getByText('Precio'));
  });
});

describe('Columns con columnas reservadas', () => {
  it('completa con columnas vacías las que faltan', async () => {
    await render(
      <Columns columns={3} testID="columns">
        <Text>Ventas</Text>
      </Columns>,
    );

    expect(screen.getByTestId('columns').children).toHaveLength(3);
    expect(screen.getByText('Ventas')).toBeOnTheScreen();
  });

  it('no agrega nada si ya están todas', async () => {
    await render(
      <Columns columns={2} testID="columns">
        <Text>Ventas</Text>
        <Text>Compras</Text>
      </Columns>,
    );

    expect(screen.getByTestId('columns').children).toHaveLength(2);
  });
});

describe('Tabs', () => {
  const TABS = [
    { key: 'profile', label: 'Perfil', icon: 'account' },
    { key: 'business', label: 'Negocio' },
  ] as const;

  it('es una barra de pestañas con la activa marcada', async () => {
    await render(
      <Tabs activeKey="profile" label="Ajustes" onChange={jest.fn()} tabs={TABS} testID="tabs" />,
    );

    expect(screen.getByTestId('tabs')).toHaveProp('role', 'tablist');
    expect(screen.getByTestId('tabs')).toHaveProp('accessibilityLabel', 'Ajustes');
    expect(screen.getByRole('tab', { name: 'Perfil' })).toBeSelected();
    expect(screen.getByRole('tab', { name: 'Negocio' })).not.toBeSelected();
  });

  it('avisa qué pestaña se eligió', async () => {
    const onChange = jest.fn();
    await render(<Tabs activeKey="profile" label="Ajustes" onChange={onChange} tabs={TABS} />);

    await fireEvent.press(screen.getByRole('tab', { name: 'Negocio' }));

    expect(onChange).toHaveBeenCalledWith('business');
  });
});

describe('Card', () => {
  it('muestra el título como encabezado y su contenido', async () => {
    await render(
      <Card title="Resumen">
        <Text>Ventas del día</Text>
      </Card>,
    );

    expect(screen.getByRole('heading', { name: 'Resumen' })).toBeOnTheScreen();
    expect(screen.getByText('Ventas del día')).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('con onPress es un botón que se puede presionar', async () => {
    const onPress = jest.fn();
    await render(
      <Card accessibilityLabel="Abrir resumen" onPress={onPress}>
        <Text>Ventas del día</Text>
      </Card>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir resumen' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('Divider', () => {
  it('se anuncia como separador en ambas orientaciones', async () => {
    await render(
      <>
        <Divider testID="horizontal" />
        <Divider orientation="vertical" testID="vertical" />
      </>,
    );

    expect(screen.getByTestId('horizontal')).toHaveProp('role', 'separator');
    expect(screen.getByTestId('vertical')).toHaveProp('role', 'separator');
  });
});

describe('ScrollArea', () => {
  it('dibuja su contenido y respeta la orientación', async () => {
    await render(
      <ScrollArea horizontal testID="area">
        <Text>Elemento</Text>
      </ScrollArea>,
    );

    expect(screen.getByTestId('area')).toHaveProp('horizontal', true);
    expect(screen.getByText('Elemento')).toBeOnTheScreen();
  });
});

describe('Screen', () => {
  it('muestra título, subtítulo, acciones y contenido', async () => {
    await render(
      <Screen actions={<Text>Acción</Text>} subtitle="12 activos" title="Productos">
        <Text>Contenido</Text>
      </Screen>,
    );

    expect(screen.getByRole('heading', { name: 'Productos' })).toBeOnTheScreen();
    expect(screen.getByText('12 activos')).toBeOnTheScreen();
    expect(screen.getByText('Acción')).toBeOnTheScreen();
    expect(screen.getByText('Contenido')).toBeOnTheScreen();
  });

  it('con panel lateral y pie los muestra junto al contenido', async () => {
    await render(
      <Screen
        aside={<Text>Carrito</Text>}
        asideTestID="aside"
        footer={<Text>Resumen</Text>}
        title="Productos"
      >
        <Text>Contenido</Text>
      </Screen>,
    );

    expect(screen.getByTestId('aside')).toContainElement(screen.getByText('Carrito'));
    expect(screen.getByTestId('aside')).not.toContainElement(screen.getByText('Contenido'));
    expect(screen.getByText('Resumen')).toBeOnTheScreen();
  });

  it('sin panel lateral no reserva su lugar', async () => {
    await render(
      <Screen asideTestID="aside">
        <Text>Contenido</Text>
      </Screen>,
    );

    expect(screen.queryByTestId('aside')).toBeNull();
  });

  it('reserva los márgenes seguros del dispositivo', async () => {
    await render(
      <Screen scroll={false} testID="screen">
        <Text>Contenido</Text>
      </Screen>,
    );

    expect(screen.getByTestId('screen')).toHaveStyle({ paddingTop: 24, paddingBottom: 16 });
  });

  it('dentro de AppShell no los reserva otra vez', async () => {
    await render(
      <AppShell entries={[]} onNavigate={jest.fn()} testID="shell" title="Companion">
        <Screen testID="screen">
          <Text>Contenido</Text>
        </Screen>
      </AppShell>,
    );

    expect(screen.getByTestId('shell')).toHaveStyle({ paddingTop: 24 });
    expect(screen.getByTestId('screen')).not.toHaveStyle({ paddingTop: 24 });
  });

  describe('con el teclado en pantalla de Android', () => {
    /** Lo que cede el contenido: el primer contenedor con margen inferior propio. */
    const contentPadding = () => {
      let node = screen.getByText('Contenido').parent;
      while (node && StyleSheet.flatten(node.props.style)?.paddingBottom === undefined) {
        node = node.parent;
      }
      return StyleSheet.flatten(node?.props.style)?.paddingBottom;
    };

    it.each([true, false])(
      'el contenido queda sobre el teclado y vuelve al ocultarlo (con desplazamiento: %s)',
      async (scroll) => {
        await render(
          <Screen scroll={scroll}>
            <Text>Contenido</Text>
          </Screen>,
        );
        expect(contentPadding()).toBe(0);

        await showKeyboard();
        expect(contentPadding()).toBe(KEYBOARD_HEIGHT);

        await hideKeyboard();
        expect(contentPadding()).toBe(0);
      },
    );

    it.each([
      ['más baja que el teclado: cede la diferencia', 90, KEYBOARD_HEIGHT - 90],
      ['más alta que el teclado: no cede nada', KEYBOARD_HEIGHT + 50, 0],
    ])('con una barra al pie %s', async (_case, footerHeight, expected) => {
      await render(
        <Screen footer={<Text>Resumen</Text>}>
          <Text>Contenido</Text>
        </Screen>,
      );
      await fireEvent(screen.getByText('Resumen').parent!, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 601, height: footerHeight } },
      });

      await showKeyboard();

      expect(contentPadding()).toBe(expected);
    });
  });
});
