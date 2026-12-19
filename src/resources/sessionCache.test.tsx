import { act, screen, waitFor } from '@testing-library/react-native';
import { Profiler } from 'react';

import { LOCAL_RESOURCES } from '@/core/navigation';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import { createGrant, createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';

import { ResourceListScreen } from './ResourceListScreen';

/**
 * Cambio de negocio en la misma pestaña con la lista de productos en caché:
 * con el catálogo, los proveedores y la base local de la app. La pantalla nunca
 * debe mostrar un producto del negocio anterior, ni al abrirse la base nueva
 * ni mientras llega su consulta.
 */

const OLD_PRODUCT = 'Cuaderno del negocio uno';
const NEW_PRODUCT = 'Lápiz del negocio dos';
const LOCAL_TABLES = LOCAL_RESOURCES.map(([, local]) => local);

function productsResource() {
  const resolved = findResource('catalog', 'products');
  if (!resolved) {
    throw new Error('El recurso de productos no está registrado.');
  }
  return resolved;
}

function seedProduct(db: TestDatabase, id: string, name: string): void {
  db.seed('ope_producto', {
    id,
    nombre: name,
    id_tipo_producto_fk: 1,
    id_unidad_medida_fk: 1,
    controla_inventario: 1,
    id_estatus_fk: 1,
    version: 1,
  });
  db.seed('ope_variante', {
    id: `${id}-variante`,
    id_producto_fk: id,
    nombre: 'Pieza',
    precio: '10.00',
    costo: '5.0000',
    id_estatus_fk: 1,
    version: 1,
  });
}

it('al cambiar de negocio con la lista en caché, nunca se ve un producto del negocio anterior', async () => {
  const first = new TestDatabase(LOCAL_TABLES, 'negocio-1');
  const second = new TestDatabase(LOCAL_TABLES, 'negocio-2');
  seedProduct(first, 'producto-1', OLD_PRODUCT);
  seedProduct(second, 'producto-2', NEW_PRODUCT);
  const byFile: Record<string, TestDatabase> = {
    'prueba_business-1_user-1.db': first,
    'prueba_business-2_user-1.db': second,
  };

  const secondBusiness = createGrant([], 2);
  secondBusiness.summary.business = { ...secondBusiness.summary.business, id: 'business-2' };
  const permissions = ['catalogo.producto.ver'];
  secondBusiness.summary.permissions = permissions;
  const { store } = await createSignedInStore(permissions, {
    'POST /sync/token/': () => ({
      body: { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' },
    }),
    'POST /auth/switch/': () => ({ body: secondBusiness }),
  });

  // Cada vez que la pantalla se dibuja con la sesión del negocio 2, se revisa qué muestra.
  const leaks: string[] = [];
  const check = (phase: string) => {
    const state = store.getState();
    const business = state.status === 'signedIn' ? state.summary.business.id : '-';
    if (business === 'business-2' && screen.queryAllByText(OLD_PRODUCT).length > 0) {
      leaks.push(phase);
    }
  };

  const { resource, basePath } = productsResource();
  await renderWithApp(
    <Profiler id="catalogo" onRender={(_id, phase) => check(phase)}>
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={(_schema, filename) => byFile[filename].powerSync}
        resources={LOCAL_RESOURCES}
      >
        <ResourceListScreen basePath={basePath} config={resource} />
      </SyncProvider>
    </Profiler>,
    store,
  );
  // La lista del negocio 1 queda en caché.
  expect(await screen.findByText(OLD_PRODUCT)).toBeTruthy();

  // La base nueva abre, pero su consulta no llega hasta soltarla.
  const release = second.holdReads();
  await act(() => store.switchBusiness('business-2'));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  check('con la base nueva abierta y su consulta en camino');
  expect(screen.queryByText(OLD_PRODUCT)).toBeNull();

  await act(async () => release());
  expect(await screen.findByText(NEW_PRODUCT)).toBeTruthy();
  check('con la consulta del negocio 2 ya llegada');

  await waitFor(() => expect(screen.queryByText(OLD_PRODUCT)).toBeNull());
  expect(leaks).toEqual([]);
});
