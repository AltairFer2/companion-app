import { act, screen, waitFor } from '@testing-library/react-native';
import { Profiler } from 'react';

import { LOCAL_RESOURCES } from '@/core/navigation';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import { createGrant, createSignedInStore, renderWithApp } from '@/core/testing';
import { findResource } from '@/modules';

import { ResourceListScreen } from './ResourceListScreen';

/**
 * Cambio de negocio en la misma pestaña con la lista de un recurso en caché:
 * con el catálogo, los proveedores y la base local de la app. La pantalla nunca
 * debe mostrar un registro del negocio anterior, ni al abrirse la base nueva
 * ni mientras llega su consulta.
 */

const LOCAL_TABLES = LOCAL_RESOURCES.map(([, local]) => local);

function resourceOf(module: string, key: string) {
  const resolved = findResource(module, key);
  if (!resolved) {
    throw new Error(`El recurso ${module}/${key} no está registrado.`);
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

function seedPaymentMethod(db: TestDatabase, id: string, name: string): void {
  db.seed('ope_metodo_pago', {
    id,
    nombre: name,
    id_tipo_metodo_pago_fk: 1,
    id_estatus_fk: 1,
    version: 1,
  });
}

interface Case {
  module: string;
  key: string;
  permission: string;
  seed: (db: TestDatabase, id: string, name: string) => void;
  old: string;
  next: string;
}

const CASES: [string, Case][] = [
  [
    'un producto',
    {
      module: 'catalog',
      key: 'products',
      permission: 'catalogo.producto.ver',
      seed: seedProduct,
      old: 'Cuaderno del negocio uno',
      next: 'Lápiz del negocio dos',
    },
  ],
  [
    'una forma de pago',
    {
      module: 'sales',
      key: 'payment-methods',
      permission: 'ventas.metodo_pago.ver',
      seed: seedPaymentMethod,
      old: 'Caja del negocio uno',
      next: 'Terminal del negocio dos',
    },
  ],
];

it.each(CASES)(
  'al cambiar de negocio con la lista en caché, nunca se ve %s del negocio anterior',
  async (_what, { module, key, permission, seed, old: OLD_ROW, next: NEW_ROW }) => {
    const first = new TestDatabase(LOCAL_TABLES, 'negocio-1');
    const second = new TestDatabase(LOCAL_TABLES, 'negocio-2');
    seed(first, 'registro-1', OLD_ROW);
    seed(second, 'registro-2', NEW_ROW);
    const byFile: Record<string, TestDatabase> = {
      'prueba_business-1_user-1.db': first,
      'prueba_business-2_user-1.db': second,
    };

    const secondBusiness = createGrant([], 2);
    secondBusiness.summary.business = { ...secondBusiness.summary.business, id: 'business-2' };
    const permissions = [permission];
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
      if (business === 'business-2' && screen.queryAllByText(OLD_ROW).length > 0) {
        leaks.push(phase);
      }
    };

    const { resource, basePath } = resourceOf(module, key);
    await renderWithApp(
      <Profiler id="catalogo" onRender={(_id, phase) => check(phase)}>
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={(_schema, filename) => byFile[filename].opened()}
          resources={LOCAL_RESOURCES}
        >
          <ResourceListScreen basePath={basePath} config={resource} />
        </SyncProvider>
      </Profiler>,
      store,
    );
    // La lista del negocio 1 queda en caché.
    expect(await screen.findByText(OLD_ROW)).toBeTruthy();

    // La base nueva abre, pero su consulta no llega hasta soltarla.
    const release = second.holdReads();
    await act(() => store.switchBusiness('business-2'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    check('con la base nueva abierta y su consulta en camino');
    expect(screen.queryByText(OLD_ROW)).toBeNull();

    await act(async () => release());
    expect(await screen.findByText(NEW_ROW)).toBeTruthy();
    check('con la consulta del negocio 2 ya llegada');

    await waitFor(() => expect(screen.queryByText(OLD_ROW)).toBeNull());
    expect(leaks).toEqual([]);
  },
);
