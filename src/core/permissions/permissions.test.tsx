import { screen } from '@testing-library/react-native';

import { buildMenu, activeEntryKey } from '@/core/navigation';
import { createSignedInStore, createSummary, renderWithApp } from '@/core/testing';
import { modules } from '@/modules';
import { Text } from '@/ui';

import { Can, hasPermission, useCan } from './index';

function Probe({ permission }: { permission: string }) {
  return <Text>{useCan(permission) ? 'permitido' : 'negado'}</Text>;
}

describe('permisos', () => {
  it('sin sesión no hay permiso alguno', () => {
    expect(hasPermission(null, 'catalogo.producto.ver')).toBe(false);
  });

  it('solo cuenta el permiso exacto que entregó la API', () => {
    const summary = createSummary(['catalogo.producto.ver']);

    expect(hasPermission(summary, 'catalogo.producto.ver')).toBe(true);
    expect(hasPermission(summary, 'catalogo.producto.editar')).toBe(false);
    expect(hasPermission(summary, 'catalogo.producto')).toBe(false);
  });

  it('useCan responde con los permisos de la sesión abierta', async () => {
    const { store } = await createSignedInStore(['catalogo.producto.ver']);

    await renderWithApp(
      <>
        <Probe permission="catalogo.producto.ver" />
        <Probe permission="catalogo.producto.inactivar" />
      </>,
      store,
    );

    expect(screen.getByText('permitido')).toBeOnTheScreen();
    expect(screen.getByText('negado')).toBeOnTheScreen();
  });

  it('<Can> muestra su contenido solo con permiso, o la alternativa', async () => {
    const { store } = await createSignedInStore(['catalogo.producto.crear']);

    await renderWithApp(
      <>
        <Can permission="catalogo.producto.crear">
          <Text>Nuevo producto</Text>
        </Can>
        <Can permission="catalogo.producto.inactivar">
          <Text>Inactivar</Text>
        </Can>
        <Can fallback={<Text>Sin acceso</Text>} permission="ventas.venta.cancelar">
          <Text>Cancelar venta</Text>
        </Can>
      </>,
      store,
    );

    expect(screen.getByText('Nuevo producto')).toBeOnTheScreen();
    expect(screen.queryByText('Inactivar')).toBeNull();
    expect(screen.queryByText('Cancelar venta')).toBeNull();
    expect(screen.getByText('Sin acceso')).toBeOnTheScreen();
  });
});

describe('menú', () => {
  const can = (granted: string[]) => (permission: string) => granted.includes(permission);

  it('sin permisos quedan el inicio y el perfil, que es de cada quien', () => {
    expect(buildMenu(modules, can([])).map((entry) => entry.key)).toEqual([
      'home',
      'settings/profile',
    ]);
  });

  it('muestra solo los recursos que la sesión puede ver, con su ruta', () => {
    const entries = buildMenu(modules, can(['catalogo.producto.ver', 'clientes.cliente.ver']));

    expect(entries.map((entry) => [entry.label, entry.href])).toEqual([
      ['Inicio', '/'],
      ['Productos', '/catalog/products'],
      ['Lista de precios', '/catalog/variants'],
      ['Clientes', '/customers/customers'],
      ['Mi perfil', '/settings/profile'],
    ]);
  });

  it('los datos del negocio solo aparecen para quien puede editarlos', () => {
    const viewer = buildMenu(modules, can(['organizacion.negocio.ver']));
    const editor = buildMenu(modules, can(['organizacion.negocio.editar']));

    expect(viewer.map((entry) => entry.key)).toEqual(['home', 'settings/profile']);
    expect(editor.map((entry) => [entry.label, entry.href])).toEqual([
      ['Inicio', '/'],
      ['Mi negocio', '/settings/business'],
      ['Mi perfil', '/settings/profile'],
    ]);
  });

  it('un permiso de editar sin el de ver no abre el recurso', () => {
    const entries = buildMenu(modules, can(['catalogo.impuesto.editar']));

    expect(entries.map((entry) => entry.key)).toEqual(['home', 'settings/profile']);
  });

  it('marca la entrada de la ruta actual, también en sus subrutas', () => {
    const entries = buildMenu(modules, () => true);

    expect(activeEntryKey(entries, '/')).toBe('home');
    expect(activeEntryKey(entries, '/catalog/products')).toBe('catalog/products');
    expect(activeEntryKey(entries, '/catalog/products/abc/edit')).toBe('catalog/products');
    expect(activeEntryKey(entries, '/settings/profile')).toBe('settings/profile');
    expect(activeEntryKey(entries, '/otra/ruta')).toBe('home');
  });
});
