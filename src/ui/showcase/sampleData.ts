/** Datos inventados para la muestra de componentes. No salen de ninguna API. */
export interface SampleProduct {
  id: string;
  name: string;
  sku: string;
  category: SampleCategory;
  price: number;
  stock: number;
}

export type SampleCategory = 'papeleria' | 'ferreteria' | 'abarrotes';

export const SAMPLE_CATEGORY_LABELS: Record<SampleCategory, string> = {
  papeleria: 'Papelería',
  ferreteria: 'Ferretería',
  abarrotes: 'Abarrotes',
};

export const SAMPLE_CATEGORY_OPTIONS = (
  Object.entries(SAMPLE_CATEGORY_LABELS) as [SampleCategory, string][]
).map(([value, label]) => ({ value, label }));

export const LOW_STOCK_THRESHOLD = 10;

export const SAMPLE_PRODUCTS: readonly SampleProduct[] = [
  {
    id: '1',
    name: 'Cuaderno profesional 100 hojas',
    sku: 'PAP-0001',
    category: 'papeleria',
    price: 42.5,
    stock: 120,
  },
  {
    id: '2',
    name: 'Lápiz de grafito No. 2',
    sku: 'PAP-0002',
    category: 'papeleria',
    price: 6,
    stock: 480,
  },
  {
    id: '3',
    name: 'Bolígrafo azul punto medio',
    sku: 'PAP-0003',
    category: 'papeleria',
    price: 8.5,
    stock: 8,
  },
  {
    id: '4',
    name: 'Martillo de uña 16 oz',
    sku: 'FER-0001',
    category: 'ferreteria',
    price: 189,
    stock: 14,
  },
  {
    id: '5',
    name: 'Desarmador de cruz 6 pulgadas',
    sku: 'FER-0002',
    category: 'ferreteria',
    price: 64.9,
    stock: 0,
  },
  {
    id: '6',
    name: 'Cinta de aislar negra 18 m',
    sku: 'FER-0003',
    category: 'ferreteria',
    price: 27,
    stock: 65,
  },
  {
    id: '7',
    name: 'Arroz blanco 1 kg',
    sku: 'ABA-0001',
    category: 'abarrotes',
    price: 31.5,
    stock: 40,
  },
  {
    id: '8',
    name: 'Frijol negro 1 kg',
    sku: 'ABA-0002',
    category: 'abarrotes',
    price: 38,
    stock: 6,
  },
  {
    id: '9',
    name: 'Aceite vegetal 900 ml',
    sku: 'ABA-0003',
    category: 'abarrotes',
    price: 46.9,
    stock: 22,
  },
  {
    id: '10',
    name: 'Azúcar estándar 1 kg',
    sku: 'ABA-0004',
    category: 'abarrotes',
    price: 29.5,
    stock: 75,
  },
  {
    id: '11',
    name: 'Pegamento blanco 250 g',
    sku: 'PAP-0004',
    category: 'papeleria',
    price: 24,
    stock: 33,
  },
  {
    id: '12',
    name: 'Flexómetro 5 m',
    sku: 'FER-0004',
    category: 'ferreteria',
    price: 98,
    stock: 12,
  },
];

const moneyFormatter = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export function formatSampleMoney(amount: number): string {
  return moneyFormatter.format(amount);
}

/** Persona y negocio inventados, para las muestras de perfil. */
export const SAMPLE_PERSON = { name: 'Ana López', role: 'Propietaria' } as const;
export const SAMPLE_BUSINESS_NAME = 'Papelería Luna';
