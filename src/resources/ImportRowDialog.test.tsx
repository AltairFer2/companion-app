/** La ventana que corrige una fila de una importación antes de guardarla. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import type { ImportField, ImportRow } from '@/core/api';
import { createSignedInStore, renderWithApp } from '@/core/testing';

import { IMPORT_ROW_DIALOG_ID, ImportRowDialog } from './ImportRowDialog';

const SCREEN_TIMEOUT_MS = 5000;

const FIELDS: ImportField[] = [
  { key: 'name', title: 'Nombre', is_required: true, input: 'text', editable: true, choices: [] },
  {
    key: 'kind',
    title: 'Producto o servicio',
    is_required: false,
    input: 'choice',
    editable: true,
    choices: [
      { value: 'producto', name: 'Producto' },
      { value: 'servicio', name: 'Servicio' },
    ],
  },
  {
    key: 'quantity',
    title: 'Cantidad',
    is_required: false,
    input: 'decimal',
    editable: false,
    choices: [],
  },
];

const ROW: ImportRow = {
  row: 7,
  action: 'failed',
  title: 'Acta de nacimiento',
  message: 'Precio de venta: falta. Corrígelo en la fila.',
  values: { name: 'Acta de nacimiento', kind: 'producto', quantity: '0' },
};

describe('corregir una fila importada', () => {
  it('muestra el error, ofrece las opciones del dato y entrega solo lo que cambió', async () => {
    const onApply = jest.fn();
    const onClose = jest.fn();
    const { store } = await createSignedInStore([]);
    await renderWithApp(
      <ImportRowDialog
        fields={FIELDS}
        onApply={onApply}
        onClose={onClose}
        row={ROW}
        values={ROW.values}
      />,
      store,
    );
    const dialog = within(
      await screen.findByTestId(IMPORT_ROW_DIALOG_ID, undefined, { timeout: SCREEN_TIMEOUT_MS }),
    );

    expect(dialog.getByText('Fila 7: Acta de nacimiento')).toBeOnTheScreen();
    expect(dialog.getByText(ROW.message)).toBeOnTheScreen();
    expect(dialog.queryByLabelText('Cantidad')).toBeNull();
    fireEvent.press(dialog.getByRole('combobox', { name: 'Producto o servicio' }));
    fireEvent.press(await screen.findByText('Servicio'));
    fireEvent.press(dialog.getByRole('button', { name: 'Aplicar' }));

    await waitFor(() => expect(onApply).toHaveBeenCalledWith({ kind: 'servicio' }));
    expect(onClose).toHaveBeenCalled();
  });
});
