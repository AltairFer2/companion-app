import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';

import type { FakeHandler } from '@/core/testing';
import { createMemoryUnitStorage, createSignedInStore, renderWithApp } from '@/core/testing';
import { Button, Text } from '@/ui';

import { catalogOptions, useCatalogs } from './index';

/**
 * Las unidades de medida al abrir la app sin conexión: se guardan en el equipo
 * en cuanto bajan y esa copia se usa mientras la API no contesta.
 */

const SAVED_UNITS = [{ id: 1, key: 'pieza', name: 'Pieza' }];
const CURRENT_UNITS = [
  { id: 1, key: 'pieza', name: 'Pieza' },
  { id: 2, key: 'kilogramo', name: 'Kilogramo' },
];
const NO_UNITS = 'sin unidades';

/** Sin red, `fetch` falla así en Android. */
const unreachable: FakeHandler = () => {
  throw new TypeError('Network request failed');
};

function Units() {
  const catalogs = useCatalogs();
  const names = catalogOptions(catalogs.data, 'units').map((option) => option.label);
  return <Text>{names.join(', ') || NO_UNITS}</Text>;
}

/** Una pantalla que usa las unidades y otra que se abre después, como al navegar. */
function TwoScreens() {
  const [secondOpen, setSecondOpen] = useState(false);
  return (
    <>
      <Units />
      {secondOpen ? <Units /> : null}
      <Button label="Abrir otra pantalla" onPress={() => setSecondOpen(true)} />
    </>
  );
}

describe('unidades de medida guardadas en el equipo', () => {
  it('se guardan en cuanto bajan, y solo ellas', async () => {
    const storage = createMemoryUnitStorage();
    const { store } = await createSignedInStore([], {
      'GET /catalogs/': () => ({
        body: { units: CURRENT_UNITS, tax_types: [{ id: 1, key: 'iva', name: 'IVA' }] },
      }),
    });

    await renderWithApp(<Units />, store, storage);

    expect(await screen.findByText('Pieza, Kilogramo')).toBeOnTheScreen();
    await waitFor(() => expect(storage.current()).toEqual(CURRENT_UNITS));
  });

  it('si la API no contesta, se usan las guardadas', async () => {
    const { store } = await createSignedInStore([], { 'GET /catalogs/': unreachable });

    await renderWithApp(<Units />, store, createMemoryUnitStorage(SAVED_UNITS));

    expect(await screen.findByText('Pieza')).toBeOnTheScreen();
  });

  it('sin copia y sin respuesta de la API no hay unidades, y no se guarda nada', async () => {
    const storage = createMemoryUnitStorage();
    const { store, api } = await createSignedInStore([], { 'GET /catalogs/': unreachable });

    await renderWithApp(<Units />, store, storage);

    await waitFor(() => expect(api.requestsTo('GET /catalogs/')).toHaveLength(1));
    expect(screen.getByText(NO_UNITS)).toBeOnTheScreen();
    expect(storage.current()).toBeNull();
  });

  it('al volver la conexión carga las unidades vigentes y renueva la copia', async () => {
    const storage = createMemoryUnitStorage(SAVED_UNITS);
    let online = false;
    const { store, api } = await createSignedInStore([], {
      'GET /catalogs/': (request) =>
        online ? { body: { units: CURRENT_UNITS } } : unreachable(request),
    });
    await renderWithApp(<TwoScreens />, store, storage);
    expect(await screen.findByText('Pieza')).toBeOnTheScreen();
    await waitFor(() => expect(api.requestsTo('GET /catalogs/')).toHaveLength(1));

    online = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir otra pantalla' }));

    await waitFor(() => expect(screen.getAllByText('Pieza, Kilogramo')).toHaveLength(2));
    expect(storage.current()).toEqual(CURRENT_UNITS);
  });
});
