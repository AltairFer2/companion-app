import { fireEvent, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';

import { COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH, setWindowWidth } from '../testing/window';
import { Text } from '../typography/Text';
import type { AppShellEntry } from './AppShell';
import { AppShell } from './AppShell';

const ENTRIES: AppShellEntry[] = [
  { key: 'sales', label: 'Ventas', icon: 'cash-register', href: '/ventas' },
  { key: 'catalog', label: 'Catálogo', icon: 'package-variant', href: '/catalogo' },
  { key: 'reports', label: 'Reportes', href: '/reportes' },
];

function renderShell(onNavigate = jest.fn(), entries = ENTRIES) {
  return render(
    <AppShell
      activeKey="catalog"
      entries={entries}
      headerActions={<Text>Sincronizado</Text>}
      menuFooter={<Text>Ana · Cajera</Text>}
      onNavigate={onNavigate}
      title="Papelería Mitsu"
    >
      <Text>Pantalla actual</Text>
    </AppShell>,
  );
}

describe('AppShell en expandido', () => {
  beforeEach(async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
  });

  it('muestra el menú lateral fijo junto al contenido', async () => {
    await renderShell();

    expect(screen.getByText('Papelería Mitsu')).toBeOnTheScreen();
    expect(screen.getAllByRole('link')).toHaveLength(ENTRIES.length);
    expect(screen.getByText('Pantalla actual')).toBeOnTheScreen();
    expect(screen.getByText('Sincronizado')).toBeOnTheScreen();
    expect(screen.getByText('Ana · Cajera')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Abrir menú' })).toBeNull();
  });

  it('marca la entrada activa', async () => {
    await renderShell();

    expect(screen.getByRole('link', { name: 'Catálogo' })).toBeSelected();
    expect(screen.getByRole('link', { name: 'Ventas' })).not.toBeSelected();
  });

  it('avisa qué entrada se eligió, con su ruta', async () => {
    const onNavigate = jest.fn();
    await renderShell(onNavigate);

    await fireEvent.press(screen.getByRole('link', { name: 'Reportes' }));

    expect(onNavigate).toHaveBeenCalledWith(ENTRIES[2]);
  });

  it('dibuja exactamente las entradas que recibe, sin decidir permisos', async () => {
    await renderShell(jest.fn(), [ENTRIES[0]]);

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Catálogo' })).toBeNull();
  });
});

describe('AppShell con marca y perfil', () => {
  const USER = { name: 'Ana López', role: 'Cajera' };

  function renderBrandedShell(onProfilePress?: () => void) {
    return render(
      <AppShell
        entries={ENTRIES}
        logoUrl="https://example.test/logo.png"
        onNavigate={jest.fn()}
        onProfilePress={onProfilePress}
        title="Papelería Mitsu"
        user={USER}
      >
        <Text>Pantalla actual</Text>
      </AppShell>,
    );
  }

  beforeEach(async () => {
    await setWindowWidth(EXPANDED_TEST_WIDTH);
  });

  it('muestra el logotipo del negocio y, debajo, el nombre de la app', async () => {
    await renderBrandedShell();

    expect(screen.getByRole('img', { name: 'Papelería Mitsu' })).toBeOnTheScreen();
    expect(screen.getByText('Companion Mitsu')).toBeOnTheScreen();
  });

  it('sin logotipo del negocio usa el isotipo de la app', async () => {
    await renderShell();

    expect(screen.getByRole('img', { name: 'Companion Mitsu' })).toBeOnTheScreen();
  });

  it('al pie del menú muestra el avatar, el nombre y el rol', async () => {
    await renderBrandedShell();

    expect(screen.getByRole('img', { name: 'Ana López' })).toBeOnTheScreen();
    expect(screen.getByText('Ana López')).toBeOnTheScreen();
    expect(screen.getByText('Cajera')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Abrir el perfil de Ana López' })).toBeNull();
  });

  it('con onProfilePress el bloque de la persona abre su perfil', async () => {
    const onProfilePress = jest.fn();
    await renderBrandedShell(onProfilePress);

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir el perfil de Ana López' }));

    expect(onProfilePress).toHaveBeenCalledTimes(1);
  });

  it('en compacto el perfil vive dentro del cajón', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    const onProfilePress = jest.fn();
    await renderBrandedShell(onProfilePress);
    expect(screen.queryByText('Cajera')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir menú' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir el perfil de Ana López' }));

    expect(onProfilePress).toHaveBeenCalledTimes(1);
  });
});

describe('AppShell en compacto', () => {
  beforeEach(async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
  });

  it('muestra la barra superior y deja el menú cerrado', async () => {
    await renderShell();

    expect(screen.getByText('Papelería Mitsu')).toBeOnTheScreen();
    expect(screen.getByText('Pantalla actual')).toBeOnTheScreen();
    expect(screen.getByText('Sincronizado')).toBeOnTheScreen();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('abre el menú como cajón y lo cierra con su botón', async () => {
    await renderShell();

    await fireEvent.press(screen.getByRole('button', { name: 'Abrir menú' }));
    expect(screen.getAllByRole('link')).toHaveLength(ENTRIES.length);
    expect(screen.getByRole('link', { name: 'Catálogo' })).toBeSelected();
    expect(screen.getByText('Ana · Cajera')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar menú' }));

    expect(screen.queryByRole('link')).toBeNull();
  });

  it('al elegir una entrada avisa y cierra el cajón', async () => {
    const onNavigate = jest.fn();
    await renderShell(onNavigate);
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir menú' }));

    await fireEvent.press(screen.getByRole('link', { name: 'Ventas' }));

    expect(onNavigate).toHaveBeenCalledWith(ENTRIES[0]);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('AppShell al cruzar el punto de quiebre', () => {
  it.each([
    ['al ensanchar', COMPACT_TEST_WIDTH, EXPANDED_TEST_WIDTH],
    ['al angostar', EXPANDED_TEST_WIDTH, COMPACT_TEST_WIDTH],
  ])('%s cambia el menú sin desmontar la pantalla actual', async (_direction, from, to) => {
    const onMount = jest.fn();
    const onUnmount = jest.fn();
    function CurrentScreen() {
      useEffect(() => {
        onMount();
        return onUnmount;
      }, []);
      return <Text>Pantalla actual</Text>;
    }
    await setWindowWidth(from);
    await render(
      <AppShell entries={ENTRIES} onNavigate={jest.fn()} title="Papelería Mitsu">
        <CurrentScreen />
      </AppShell>,
    );

    await setWindowWidth(to);

    expect(screen.queryAllByRole('link')).toHaveLength(to > from ? ENTRIES.length : 0);
    expect(screen.queryAllByRole('button', { name: 'Abrir menú' })).toHaveLength(to > from ? 0 : 1);
    expect(onMount).toHaveBeenCalledTimes(1);
    expect(onUnmount).not.toHaveBeenCalled();
  });

  it('con el cajón abierto, al ensanchar queda solo el menú fijo', async () => {
    await setWindowWidth(COMPACT_TEST_WIDTH);
    await renderShell();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir menú' }));

    await setWindowWidth(EXPANDED_TEST_WIDTH);

    expect(screen.getAllByRole('link')).toHaveLength(ENTRIES.length);
    expect(screen.queryByRole('button', { name: 'Cerrar menú' })).toBeNull();
  });
});
