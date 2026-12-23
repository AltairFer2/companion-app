import type { Schemas } from '@/core/api';
import { formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
import type { LocalTable } from '@/core/sync';
import type { ModuleConfig } from '@/resources';
import type { IconName } from '@/ui';
import { defineResource } from '@/resources';

/** Límites que ya valida la API; repetirlos aquí avisa antes de enviar. */
const CATEGORY_NAME_MAX = 100;
const PRODUCT_NAME_MAX = 150;
const VARIANT_NAME_MAX = 100;
const SKU_MAX = 40;
const BRAND_NAME_MAX = 80;
/** Ganancia máxima que se acepta: diez veces el costo. */
const MAX_MARGIN = 1000;
/** El costo promedio guarda más decimales que el precio. */
const COST_DECIMALS = 4;
/** «Pieza», del catálogo de unidades: la de casi todo lo que se vende. */
const UNIT_PIECE = 1;
/** Tipos de producto del catálogo `cat_tipo_producto`. */
const PRODUCT_TYPE_SIMPLE = 1;
const PRODUCT_TYPE_SERVICE = 3;

// --- En el dispositivo --------------------------------------------------------------
// Qué columna de la base local guarda cada campo de la API. Con esto las listas
// se leen sin conexión y los cambios se suben cuando vuelve.

const NAME_COLUMN = { column: 'nombre', type: 'text' } as const;

const LOCAL_CATEGORIES: LocalTable = {
  table: 'ope_categoria',
  fields: {
    name: NAME_COLUMN,
    parent: { column: 'id_categoria_padre_fk', type: 'text' },
    sort_order: { column: 'orden', type: 'integer' },
  },
  search: ['name'],
};

const LOCAL_BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: NAME_COLUMN },
  search: ['name'],
};

/**
 * Pieza propia del producto: la API recibe «es un servicio» y lo guarda como
 * tipo de producto. Sin conexión se hace la misma conversión.
 */
function productTypeFor(
  body: Readonly<Record<string, unknown>>,
  current: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> {
  if (!('is_service' in body)) {
    return { ...body };
  }
  const previous = Number(current?.product_type_id ?? PRODUCT_TYPE_SIMPLE);
  const kept = previous === PRODUCT_TYPE_SERVICE ? PRODUCT_TYPE_SIMPLE : previous;
  return { ...body, product_type_id: body.is_service ? PRODUCT_TYPE_SERVICE : kept };
}

const LOCAL_PRODUCTS: LocalTable = {
  table: 'ope_producto',
  fields: {
    name: NAME_COLUMN,
    description: { column: 'descripcion', type: 'text' },
    category: { column: 'id_categoria_fk', type: 'text' },
    brand: { column: 'id_marca_fk', type: 'text' },
    product_type_id: { column: 'id_tipo_producto_fk', type: 'integer' },
    unit_id: { column: 'id_unidad_medida_fk', type: 'integer' },
    tracks_inventory: { column: 'controla_inventario', type: 'boolean' },
    image_url: { column: 'url_imagen', type: 'text' },
  },
  search: ['name', 'variants.sku'],
  children: {
    variants: {
      kind: 'rows',
      table: 'ope_variante',
      parentColumn: 'id_producto_fk',
      fields: {
        name: NAME_COLUMN,
        sku: { column: 'sku', type: 'text' },
        price: { column: 'precio', type: 'text' },
        // Sin costo capturado no viaja: la API no acepta nulo y guarda 0.
        cost: { column: 'costo', type: 'text', omitWhenNull: true },
      },
    },
  },
  lookups: {
    category_name: { table: 'ope_categoria', key: 'id_categoria_fk', column: 'nombre' },
    brand_name: { table: 'ope_marca', key: 'id_marca_fk', column: 'nombre' },
  },
  derived: { is_service: (row) => row.product_type_id === PRODUCT_TYPE_SERVICE },
  prepare: productTypeFor,
};

const categories = defineResource<Schemas['Category']>({
  key: 'categories',
  path: '/categories/',
  local: LOCAL_CATEGORIES,
  icon: 'shape-outline',
  title: t('catalog.categories.title'),
  singular: t('catalog.categories.singular'),
  permissions: {
    view: 'catalogo.categoria.ver',
    create: 'catalogo.categoria.crear',
    update: 'catalogo.categoria.editar',
    deactivate: 'catalogo.categoria.inactivar',
  },
  describe: (category) => category.name,
  searchPlaceholder: t('catalog.categories.search'),
  columns: [{ key: 'name', title: t('field.name'), value: (category) => category.name }],
  fields: [
    {
      name: 'name',
      label: t('field.name'),
      type: 'text',
      required: true,
      maxLength: CATEGORY_NAME_MAX,
    },
    {
      name: 'parent',
      label: t('catalog.categories.parent'),
      type: 'select',
      options: { kind: 'resource', path: '/categories/' },
      helpText: t('catalog.categories.parentHelp'),
    },
  ],
});

const PRESENTATION_SEPARATOR = ' · ';

function priceRange(product: Schemas['Product']): string {
  const prices = (product.variants ?? []).map((variant) => Number(variant.price));
  if (prices.length === 0) {
    return '';
  }
  const lowest = Math.min(...prices);
  const highest = Math.max(...prices);
  return lowest === highest
    ? formatMoney(lowest)
    : t('catalog.products.priceRange', { from: formatMoney(lowest), to: formatMoney(highest) });
}

/** Las presentaciones del producto en una línea: «Profesional · Francés». */
function presentationNames(product: Schemas['Product']): string | undefined {
  const names = (product.variants ?? [])
    .map((variant) => variant.name?.trim())
    .filter((name): name is string => Boolean(name));
  return names.length > 0 ? names.join(PRESENTATION_SEPARATOR) : undefined;
}

// --- Costo, ganancia y precio ----------------------------------------------------

const CENTS = 100;

function numberOf(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function round(value: number): number {
  return Math.round(value * CENTS) / CENTS;
}

/** Precio que deja la ganancia pedida sobre el costo. */
function priceFromMargin(group: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const cost = numberOf(group.cost);
  const margin = numberOf(group.margin);
  return cost !== null && margin !== null ? { price: round(cost * (1 + margin / CENTS)) } : {};
}

/** Ganancia que deja el precio sobre el costo. Sin costo no hay ganancia que calcular. */
function marginFromPrice(group: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const cost = numberOf(group.cost);
  const price = numberOf(group.price);
  return cost !== null && cost > 0 && price !== null
    ? { margin: round((price / cost - 1) * CENTS) }
    : {};
}

/** Al cambiar el costo se mantiene la ganancia, si ya la hay; si no, se calcula del precio. */
function afterCostChange(group: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return numberOf(group.margin) !== null ? priceFromMargin(group) : marginFromPrice(group);
}

// --- Arte generado de un producto sin foto ----------------------------------------

/** Icono por la primera palabra del nombre o de la categoría que coincida. */
const PRODUCT_ICONS: readonly (readonly [IconName, readonly string[]])[] = [
  ['notebook', ['cuaderno', 'libreta', 'agenda', 'block', 'bitacora', 'cuadernillo']],
  ['pencil', ['lapiz', 'lapicero', 'portamina', 'puntilla']],
  ['pen', ['pluma', 'boligrafo']],
  ['marker', ['marcador', 'plumon', 'resaltador', 'catrina']],
  ['eraser', ['borrador', 'goma', 'corrector']],
  ['content-cut', ['tijera']],
  ['ruler', ['regla', 'escuadra', 'transportador']],
  ['calculator', ['calculadora']],
  ['paperclip', ['clip', 'grapa', 'engrapadora', 'broche', 'agarrapapel']],
  ['folder', ['folder', 'carpeta', 'archivador']],
  ['palette', ['acuarela', 'pintura', 'color', 'crayon', 'crayola', 'plastilina', 'gis']],
  ['brush', ['pincel', 'brocha']],
  ['tape-measure', ['cinta', 'diurex', 'masking']],
  ['bag-personal', ['mochila', 'lonchera', 'estuche', 'lapicera', 'cosmetiquera']],
  ['printer', ['copia', 'impresion', 'engargolado', 'enmicado', 'escaneo']],
  ['file-document-outline', ['acta', 'curp', 'tramite', 'hoja', 'papel', 'cartulina', 'sobre']],
  ['usb-flash-drive', ['usb', 'memoria']],
  ['headphones', ['audifono']],
  ['battery', ['pila', 'bateria']],
  ['gift', ['regalo', 'envoltura', 'globo', 'mono']],
  ['puzzle', ['rompecabezas', 'memorama', 'loteria', 'domino', 'didactico', 'abaco']],
  ['book-open-variant', ['libro', 'diccionario', 'cuento']],
  ['microsoft-office', ['office']],
  ['hammer', ['martillo']],
  ['screwdriver', ['desarmador']],
  ['wrench', ['llave', 'pinza']],
  ['hammer-wrench', ['taladro', 'rotomartillo']],
  ['lightbulb', ['foco']],
  ['power-plug', ['contacto', 'clavija', 'extension', 'cable']],
  ['format-paint', ['rodillo', 'esmalte', 'thinner']],
  ['lock', ['candado', 'chapa', 'cerradura']],
  ['bottle-soda', ['refresco', 'agua', 'jugo']],
  ['coffee', ['cafe']],
  ['bread-slice', ['pan', 'bolillo', 'galleta']],
  ['cheese', ['queso', 'leche', 'yogurt', 'crema']],
  ['egg', ['huevo']],
  ['candy', ['dulce', 'chocolate', 'chicle', 'paleta']],
  ['spray-bottle', ['jabon', 'cloro', 'detergente', 'suavizante']],
  ['broom', ['escoba', 'trapeador', 'jerga']],
  ['silverware-fork-knife', ['desayuno', 'comida', 'platillo', 'orden']],
];
const FALLBACK_PRODUCT_ICON: IconName = 'package-variant-closed';

/** Palabras sin acentos, en minúsculas y en singular aproximado. */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word))
    .map((word) => (word.endsWith('ce') ? `${word.slice(0, -2)}z` : word));
}

function productIcon(product: Schemas['Product']): IconName {
  const named = [...words(product.name), ...words(product.category_name ?? '')];
  const match = PRODUCT_ICONS.find(([, keywords]) =>
    named.some((word) => keywords.some((keyword) => word === keyword || word.startsWith(keyword))),
  );
  return match ? match[0] : FALLBACK_PRODUCT_ICON;
}

// --- Productos --------------------------------------------------------------------

/** Con menos letras todavía no se sabe qué es el producto. */
const SUGGEST_FROM_LENGTH = 3;

const brands = defineResource<Schemas['Brand']>({
  key: 'brands',
  path: '/brands/',
  local: LOCAL_BRANDS,
  icon: 'tag-heart-outline',
  title: t('catalog.brands.title'),
  singular: t('catalog.brands.singular'),
  permissions: {
    view: 'catalogo.marca.ver',
    create: 'catalogo.marca.crear',
    update: 'catalogo.marca.editar',
    deactivate: 'catalogo.marca.inactivar',
  },
  describe: (brand) => brand.name,
  searchPlaceholder: t('catalog.brands.search'),
  columns: [{ key: 'name', title: t('field.name'), value: (brand) => brand.name }],
  fields: [
    {
      name: 'name',
      label: t('field.name'),
      type: 'text',
      required: true,
      maxLength: BRAND_NAME_MAX,
    },
  ],
});

export const products = defineResource<Schemas['Product']>({
  key: 'products',
  path: '/products/',
  local: LOCAL_PRODUCTS,
  importable: true,
  icon: 'package-variant-closed',
  title: t('catalog.products.title'),
  singular: t('catalog.products.singular'),
  permissions: {
    view: 'catalogo.producto.ver',
    create: 'catalogo.producto.crear',
    update: 'catalogo.producto.editar',
    deactivate: 'catalogo.producto.inactivar',
  },
  describe: (product) => product.name,
  searchPlaceholder: t('catalog.products.search'),
  // Como en la caja: un mosaico por producto, con su nombre y su precio.
  tiles: {
    subtitle: priceRange,
    overline: (product) => product.brand_name ?? undefined,
    detail: presentationNames,
    image: (product) => product.image_url,
    icon: productIcon,
    colorSeed: (product) => product.category_name ?? product.name,
  },
  filter: {
    param: 'category',
    label: t('catalog.products.category'),
    options: { kind: 'resource', path: '/categories/' },
  },
  suggest: {
    path: '/products/suggest/',
    query: (values) => {
      const name = typeof values.name === 'string' ? values.name.trim() : '';
      if (name.length < SUGGEST_FROM_LENGTH) {
        return null;
      }
      const query: Record<string, string> = { name };
      if (typeof values.category === 'string') {
        query.category = values.category;
      }
      return query;
    },
    fields: (suggestion: Schemas['ProductSuggestion']) => ({
      category: suggestion.category,
      brand: suggestion.brand,
      is_service: suggestion.is_service,
      'variants.name': suggestion.presentations,
    }),
  },
  columns: [
    {
      key: 'image',
      title: t('catalog.products.imageColumn'),
      value: (product) => t('catalog.products.imageOf', { name: product.name }),
      image: (product) => product.image_url,
    },
    { key: 'name', title: t('field.name'), value: (product) => product.name },
    {
      key: 'category',
      title: t('catalog.products.category'),
      value: (product) => product.category_name ?? '',
      hideOnCompact: true,
    },
    { key: 'price', title: t('catalog.variants.price'), value: priceRange, align: 'right' },
  ],
  // En el orden en que se piensa un producto: qué es, de qué grupo y marca, y cuánto deja.
  fields: [
    {
      name: 'name',
      label: t('field.name'),
      type: 'text',
      required: true,
      maxLength: PRODUCT_NAME_MAX,
    },
    {
      name: 'category',
      label: t('catalog.products.category'),
      type: 'select',
      helpText: t('catalog.products.categoryHelp'),
      options: { kind: 'resource', path: '/categories/' },
      quickCreate: {
        label: t('catalog.categories.new'),
        permission: 'catalogo.categoria.crear',
        maxLength: CATEGORY_NAME_MAX,
      },
    },
    {
      name: 'brand',
      label: t('catalog.products.brand'),
      type: 'select',
      helpText: t('catalog.products.brandHelp'),
      options: { kind: 'resource', path: '/brands/' },
      quickCreate: {
        label: t('catalog.brands.new'),
        permission: 'catalogo.marca.crear',
        maxLength: BRAND_NAME_MAX,
      },
    },
    {
      name: 'is_service',
      label: t('catalog.products.isService'),
      type: 'switch',
      helpText: t('catalog.products.isServiceHelp'),
    },
    {
      name: 'variants',
      label: t('catalog.products.variants'),
      type: 'rows',
      required: true,
      minRows: 1,
      addLabel: t('catalog.products.addVariant'),
      rowLabel: t('catalog.products.variantRow'),
      helpText: t('catalog.products.variantsHelp'),
      fields: [
        {
          name: 'cost',
          label: t('catalog.variants.cost'),
          type: 'decimal',
          decimals: COST_DECIMALS,
          min: 0,
          prefix: '$',
          helpText: t('catalog.variants.costHelp'),
          recalculate: afterCostChange,
        },
        {
          name: 'margin',
          label: t('catalog.variants.margin'),
          type: 'decimal',
          suffix: '%',
          max: MAX_MARGIN,
          helpText: t('catalog.variants.marginHelp'),
          virtual: { initial: (variant) => numberOf(marginFromPrice(variant).margin) },
          recalculate: priceFromMargin,
        },
        {
          name: 'price',
          label: t('catalog.variants.price'),
          type: 'decimal',
          required: true,
          min: 0,
          prefix: '$',
          recalculate: marginFromPrice,
        },
        {
          name: 'name',
          label: t('catalog.variants.name'),
          type: 'text',
          maxLength: VARIANT_NAME_MAX,
          helpText: t('catalog.variants.nameHelp'),
        },
        {
          name: 'sku',
          label: t('catalog.variants.sku'),
          type: 'text',
          maxLength: SKU_MAX,
          helpText: t('catalog.variants.skuHelp'),
        },
      ],
    },
    {
      name: 'image_url',
      label: t('catalog.products.image'),
      type: 'image',
      helpText: t('catalog.products.imageHelp'),
    },
    {
      name: 'unit_id',
      label: t('catalog.products.unit'),
      type: 'select',
      required: true,
      defaultValue: UNIT_PIECE,
      options: { kind: 'catalog', name: 'units' },
    },
    { name: 'description', label: t('field.description'), type: 'multiline' },
  ],
});

/** Lista de precios: cada variante que se puede vender, para corregir precio o costo rápido. */
const variants = defineResource<Schemas['Variant']>({
  key: 'variants',
  path: '/variants/',
  icon: 'tag-multiple-outline',
  title: t('catalog.variants.title'),
  singular: t('catalog.variants.singular'),
  // Una variante nace y se inactiva desde su producto: aquí solo se consulta y se edita.
  permissions: { view: 'catalogo.producto.ver', update: 'catalogo.producto.editar' },
  describe: (variant) =>
    variant.name ? `${variant.product_name} (${variant.name})` : variant.product_name,
  searchPlaceholder: t('catalog.variants.search'),
  columns: [
    { key: 'sku', title: t('catalog.variants.sku'), value: (variant) => variant.sku },
    {
      key: 'product',
      title: t('catalog.products.singularTitle'),
      value: (variant) => variant.product_name,
    },
    {
      key: 'name',
      title: t('catalog.variants.name'),
      value: (variant) => variant.name ?? '',
      hideOnCompact: true,
    },
    {
      key: 'cost',
      title: t('catalog.variants.cost'),
      value: (variant) => formatMoney(variant.cost),
      align: 'right',
      hideOnCompact: true,
    },
    {
      key: 'price',
      title: t('catalog.variants.price'),
      value: (variant) => formatMoney(variant.price),
      align: 'right',
    },
  ],
  fields: [
    {
      name: 'sku',
      label: t('catalog.variants.sku'),
      type: 'text',
      required: true,
      maxLength: SKU_MAX,
    },
    { name: 'name', label: t('catalog.variants.name'), type: 'text', maxLength: VARIANT_NAME_MAX },
    {
      name: 'price',
      label: t('catalog.variants.price'),
      type: 'decimal',
      required: true,
      min: 0,
      prefix: '$',
    },
    {
      name: 'cost',
      label: t('catalog.variants.cost'),
      type: 'decimal',
      decimals: COST_DECIMALS,
      min: 0,
      prefix: '$',
    },
  ],
});

export const catalogModule: ModuleConfig = {
  key: 'catalog',
  label: t('catalog.title'),
  // Los impuestos no se capturan: vienen incluidos en el precio y el negocio nace con el IVA.
  resources: [products, variants, categories, brands],
};
