import type { ImportField } from '@/core/api';

import { changedValues, correctionFields } from './importCorrections';

const FIELDS: ImportField[] = [
  { key: 'name', title: 'Nombre', is_required: true, input: 'text', editable: true, choices: [] },
  {
    key: 'category',
    title: 'Categoría',
    is_required: false,
    input: 'choice',
    editable: true,
    choices: [{ value: 'Escritura', name: 'Escritura' }],
  },
  {
    key: 'price',
    title: 'Precio de venta',
    is_required: false,
    input: 'decimal',
    editable: true,
    choices: [],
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

describe('correcciones de una fila importada', () => {
  it('arma un campo por dato corregible, con las opciones que da la API', () => {
    const fields = correctionFields(FIELDS, { category: 'Regalos' });

    expect(fields.map((field) => [field.name, field.type])).toEqual([
      ['name', 'text'],
      ['category', 'select'],
      ['price', 'decimal'],
    ]);
    const category = fields[1];
    // La categoría que trae el archivo se conserva aunque aún no exista.
    expect(category.type === 'select' && category.options).toEqual({
      kind: 'static',
      options: [
        { value: 'Regalos', label: 'Regalos' },
        { value: 'Escritura', label: 'Escritura' },
      ],
    });
  });

  it('devuelve solo lo que cambió y una cadena vacía para lo que se quitó', () => {
    const values = { name: 'Goma', category: 'Escritura', price: '34' };
    const fields = correctionFields(FIELDS, values);

    const changes = changedValues(fields, values, { name: 'Goma', category: null, price: 34 });

    // «34» y «34.00» son el mismo precio: no cuenta como cambio.
    expect(changes).toEqual({ category: '' });
  });

  it('captura el dato que la fila no traía', () => {
    const values = { name: 'Copia' };
    const fields = correctionFields(FIELDS, values);

    expect(changedValues(fields, values, { name: 'Copia', category: null, price: 1.5 })).toEqual({
      price: '1.50',
    });
  });
});
