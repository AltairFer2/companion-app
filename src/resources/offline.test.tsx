import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { LocalTable } from '@/core/sync';
import { SyncProvider } from '@/core/sync';
import { TestDatabase } from '@/core/sync/testDatabase';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { Button, Text } from '@/ui';

import { useResourceList, useSaveResource } from './data';
import type { ResourceConfig, ResourceRow } from './types';

/**
 * Sin red, React Query deja en pausa lo que pide a la API. Un recurso que vive
 * en el dispositivo se tiene que leer y guardar igual.
 */

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};
const config = { path: '/brands/' } as ResourceConfig<ResourceRow & { name: string }>;

function Brands() {
  const list = useResourceList(config, 1, '');
  const save = useSaveResource(config);
  return (
    <>
      <Text>{list.data?.results.map((brand) => brand.name).join(', ') ?? 'cargando'}</Text>
      <Button label="Agregar" onPress={() => save.mutate({ body: { name: 'Scribe' } })} />
    </>
  );
}

describe('recursos sin conexión', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('lee y guarda en el dispositivo aunque no haya red', async () => {
    onlineManager.setOnline(false);
    const db = new TestDatabase([BRANDS]);
    db.seed('ope_marca', { id: 'marca-1', nombre: 'Norma', id_estatus_fk: 1, version: 1 });
    const { store, api } = await createSignedInStore([]);
    await renderWithApp(
      <SyncProvider
        dbName="prueba"
        onLocalChange={jest.fn()}
        open={() => db.powerSync}
        resources={[['/brands/', BRANDS]]}
      >
        <Brands />
      </SyncProvider>,
      store,
    );

    expect(await screen.findByText('Norma')).toBeTruthy();
    fireEvent.press(screen.getByText('Agregar'));
    expect(await screen.findByText(/Scribe/)).toBeTruthy();
    expect(screen.getByText(/Norma/)).toBeTruthy();
    // Nada de esto habló con la API: se subirá cuando vuelva la conexión.
    await waitFor(() => expect(api.requestsTo('GET /brands/')).toHaveLength(0));
    expect(api.requestsTo('POST /brands/')).toHaveLength(0);
  });
});
