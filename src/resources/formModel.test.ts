import {
  apiDateToTyped,
  buildSchema,
  emptyValues,
  flattenFieldErrors,
  toFormValues,
  toRequestBody,
  typedDateToApi,
} from './formModel';
import type { FieldConfig } from './types';

const FIELDS: FieldConfig[] = [
  { name: 'name', label: 'Nombre', type: 'text', required: true, maxLength: 10 },
  { name: 'description', label: 'Descripción', type: 'multiline' },
  { name: 'email', label: 'Correo', type: 'email' },
  {
    name: 'unit_id',
    label: 'Unidad',
    type: 'select',
    required: true,
    options: { kind: 'catalog', name: 'units' },
  },
  {
    name: 'category',
    label: 'Categoría',
    type: 'select',
    options: { kind: 'resource', path: '/categories/' },
  },
  {
    name: 'tax_ids',
    label: 'Impuestos',
    type: 'multiselect',
    options: { kind: 'resource', path: '/taxes/' },
  },
  { name: 'tracks_inventory', label: 'Lleva inventario', type: 'switch' },
  { name: 'sort_order', label: 'Orden', type: 'integer', min: 0 },
  {
    name: 'variants',
    label: 'Variantes',
    type: 'rows',
    minRows: 1,
    addLabel: 'Agregar',
    rowLabel: 'Variante',
    fields: [
      { name: 'sku', label: 'SKU', type: 'text', required: true },
      { name: 'price', label: 'Precio', type: 'decimal', required: true, min: 0 },
      { name: 'cost', label: 'Costo', type: 'decimal', decimals: 4, min: 0 },
    ],
  },
];

const VALID_VALUES = {
  name: 'Cuaderno',
  description: '',
  email: '',
  unit_id: 1,
  category: null,
  tax_ids: ['tax-1'],
  tracks_inventory: true,
  sort_order: null,
  variants: [{ sku: 'CUA', price: 116, cost: null }],
};

function errorsOf(values: unknown): Record<string, string> {
  const result = buildSchema(FIELDS).safeParse(values);
  if (result.success) {
    return {};
  }
  return Object.fromEntries(
    result.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
  );
}

describe('emptyValues', () => {
  it('arranca en blanco, con los renglones mínimos de cada lista', () => {
    expect(emptyValues(FIELDS)).toEqual({
      name: '',
      description: '',
      email: '',
      unit_id: null,
      category: null,
      tax_ids: [],
      tracks_inventory: false,
      sort_order: null,
      variants: [{ sku: '', price: null, cost: null }],
    });
  });

  it('una selección con opción por omisión ya la trae elegida en un registro nuevo', () => {
    const fields: FieldConfig[] = [
      {
        name: 'unit_id',
        label: 'Unidad',
        type: 'select',
        defaultValue: 1,
        options: { kind: 'catalog', name: 'units' },
      },
    ];

    expect(emptyValues(fields)).toEqual({ unit_id: 1 });
    // Un registro guardado sin opción no la recibe de pronto al editarlo.
    expect(toFormValues(fields, { unit_id: null })).toEqual({ unit_id: null });
  });
});

describe('toFormValues', () => {
  it('convierte el dinero de la API en número y conserva el id de cada renglón', () => {
    const values = toFormValues(FIELDS, {
      id: 'product-1',
      name: 'Cuaderno',
      description: null,
      unit_id: 1,
      category: 'category-1',
      tax_ids: ['tax-1'],
      tracks_inventory: true,
      variants: [{ id: 'variant-1', name: null, sku: 'CUA', price: '116.00', cost: '80.5000' }],
    });

    expect(values).toEqual({
      name: 'Cuaderno',
      description: '',
      email: '',
      unit_id: 1,
      category: 'category-1',
      tax_ids: ['tax-1'],
      tracks_inventory: true,
      sort_order: null,
      variants: [{ id: 'variant-1', sku: 'CUA', price: 116, cost: 80.5 }],
    });
  });
});

describe('toRequestBody', () => {
  it('envía el dinero como texto con decimales fijos y los textos opcionales vacíos como null', () => {
    const body = toRequestBody(FIELDS, {
      ...VALID_VALUES,
      name: '  Cuaderno  ',
      sort_order: 3,
      variants: [
        { id: 'variant-1', sku: 'CUA', price: 116, cost: 80.5 },
        { sku: 'CUA-R', price: 120.5, cost: null },
      ],
    });

    expect(body).toEqual({
      name: 'Cuaderno',
      description: null,
      email: null,
      unit_id: 1,
      category: null,
      tax_ids: ['tax-1'],
      tracks_inventory: true,
      sort_order: 3,
      variants: [
        { id: 'variant-1', sku: 'CUA', price: '116.00', cost: '80.5000' },
        { sku: 'CUA-R', price: '120.50' },
      ],
    });
  });

  it('no envía un número opcional sin capturar', () => {
    expect(toRequestBody(FIELDS, VALID_VALUES)).not.toHaveProperty('sort_order');
  });
});

describe('buildSchema', () => {
  it('acepta un formulario completo', () => {
    expect(errorsOf(VALID_VALUES)).toEqual({});
  });

  it('señala cada campo obligatorio sin capturar', () => {
    const errors = errorsOf({
      ...VALID_VALUES,
      name: '   ',
      unit_id: null,
      variants: [{ sku: '', price: null, cost: null }],
    });

    expect(errors).toEqual({
      name: 'Este campo es obligatorio.',
      unit_id: 'Este campo es obligatorio.',
      'variants.0.sku': 'Este campo es obligatorio.',
      'variants.0.price': 'Este campo es obligatorio.',
    });
  });

  it('valida longitud, mínimos, correo y renglones mínimos', () => {
    const errors = errorsOf({
      ...VALID_VALUES,
      name: 'Un nombre demasiado largo',
      email: 'no-es-correo',
      sort_order: -1,
      variants: [],
    });

    expect(errors).toEqual({
      name: 'Máximo 10 caracteres.',
      email: 'Escribe un correo válido.',
      sort_order: 'El mínimo es 0.',
      variants: 'Agrega al menos 1.',
    });
  });

  it('un correo opcional puede ir vacío o válido', () => {
    expect(errorsOf({ ...VALID_VALUES, email: 'ana@example.com' })).toEqual({});
  });
});

describe('campo de imagen', () => {
  const OPTIONAL: FieldConfig[] = [{ name: 'image_url', label: 'Imagen', type: 'image' }];
  const REQUIRED: FieldConfig[] = [{ ...OPTIONAL[0], required: true } as FieldConfig];
  const IMAGE_PATH = '/api/v1/media/negocio/imagen.png';

  it('arranca sin imagen y conserva la que trae el registro', () => {
    expect(emptyValues(OPTIONAL)).toEqual({ image_url: null });
    expect(toFormValues(OPTIONAL, { image_url: null })).toEqual({ image_url: null });
    expect(toFormValues(OPTIONAL, { image_url: IMAGE_PATH })).toEqual({ image_url: IMAGE_PATH });
  });

  it('envía la ruta de la imagen, o null para dejar el registro sin imagen', () => {
    expect(toRequestBody(OPTIONAL, { image_url: IMAGE_PATH })).toEqual({ image_url: IMAGE_PATH });
    expect(toRequestBody(OPTIONAL, { image_url: null })).toEqual({ image_url: null });
    expect(toRequestBody(OPTIONAL, { image_url: '' })).toEqual({ image_url: null });
  });

  it('solo la exige cuando el campo es obligatorio', () => {
    expect(buildSchema(OPTIONAL).safeParse({ image_url: null }).success).toBe(true);
    expect(buildSchema(REQUIRED).safeParse({ image_url: null }).success).toBe(false);
    expect(buildSchema(REQUIRED).safeParse({ image_url: IMAGE_PATH }).success).toBe(true);
  });
});

describe('flattenFieldErrors', () => {
  it('convierte los errores de la API en rutas del formulario', () => {
    const flat = flattenFieldErrors({
      name: ['Ya existe un producto con ese nombre.', 'Otro mensaje.'],
      variants: [{}, { sku: ['Ese SKU ya está en uso.'] }],
      non_field_errors: ['Revisa las variantes.'],
    });

    expect(flat).toEqual({
      name: 'Ya existe un producto con ese nombre.',
      'variants.1.sku': 'Ese SKU ya está en uso.',
      non_field_errors: 'Revisa las variantes.',
    });
  });

  it('sin errores por campo no devuelve nada', () => {
    expect(flattenFieldErrors(undefined)).toEqual({});
  });
});

describe('fechas', () => {
  it('convierte entre como se escribe y como viaja, y rechaza fechas que no existen', () => {
    expect(typedDateToApi('5/1/2027')).toBe('2027-01-05');
    expect(typedDateToApi('31/02/2027')).toBeNull();
    expect(typedDateToApi('2027-01-05')).toBeNull();
    expect(apiDateToTyped('2027-01-05')).toBe('05/01/2027');
  });

  it('valida el formato y envía la fecha como la espera la API', () => {
    const fields: FieldConfig[] = [{ name: 'deadline', label: 'Fecha', type: 'date' }];
    const schema = buildSchema(fields);

    expect(schema.safeParse({ deadline: '' }).success).toBe(true);
    expect(schema.safeParse({ deadline: '32/01/2027' }).success).toBe(false);
    expect(toRequestBody(fields, { deadline: '15/03/2027' })).toEqual({ deadline: '2027-03-15' });
    expect(toRequestBody(fields, { deadline: '' })).toEqual({ deadline: null });
    expect(toFormValues(fields, { deadline: '2027-03-15' })).toEqual({ deadline: '15/03/2027' });
  });
});

describe('campos que dependen de otro', () => {
  const FIELDS_BY_TERM: FieldConfig[] = [
    {
      name: 'term',
      label: 'Plazo',
      type: 'select',
      required: true,
      options: { kind: 'catalog', name: 'terms' },
    },
    {
      name: 'payments',
      label: 'Pagos',
      type: 'integer',
      required: true,
      visibleWhen: { field: 'term', equals: 1 },
    },
    {
      name: 'deadline',
      label: 'Fecha',
      type: 'date',
      required: true,
      visibleWhen: { field: 'term', equals: 2 },
    },
  ];

  it('solo es obligatorio mientras se ve', () => {
    const schema = buildSchema(FIELDS_BY_TERM);

    expect(schema.safeParse({ term: 1, payments: 4, deadline: '' }).success).toBe(true);
    expect(schema.safeParse({ term: 2, payments: null, deadline: '' }).success).toBe(false);
    expect(schema.safeParse({ term: 2, payments: null, deadline: '01/02/2027' }).success).toBe(
      true,
    );
  });

  it('oculto no se envía', () => {
    expect(toRequestBody(FIELDS_BY_TERM, { term: 1, payments: 4, deadline: '' })).toEqual({
      term: 1,
      payments: 4,
    });
  });

  it('marca todos los faltantes de una vez, aunque otros campos ya tengan error', () => {
    expect(errorsOfFields(FIELDS_BY_TERM, { term: null, payments: null, deadline: '' })).toEqual({
      term: 'Este campo es obligatorio.',
    });
    expect(
      errorsOfFields([...FIELDS, ...FIELDS_BY_TERM], {
        ...VALID_VALUES,
        name: '',
        term: 1,
        payments: null,
        deadline: '',
      }),
    ).toEqual({ name: 'Este campo es obligatorio.', payments: 'Este campo es obligatorio.' });
  });
});

function errorsOfFields(fields: FieldConfig[], values: unknown): Record<string, string> {
  const result = buildSchema(fields).safeParse(values);
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.'), issue.message]));
}
