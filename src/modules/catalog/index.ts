import type { Schemas } from '@/core/api';
import { catalogRow } from '@/core/catalogs';
import { formatMoney, formatRate } from '@/core/format';
import { t } from '@/core/i18n';
import type { ModuleConfig } from '@/resources';
import { defineResource } from '@/resources';

/** Límites que ya valida la API; repetirlos aquí avisa antes de enviar. */
const CATEGORY_NAME_MAX = 100;
const TAX_NAME_MAX = 60;
const PRODUCT_NAME_MAX = 150;
const VARIANT_NAME_MAX = 100;
const SKU_MAX = 40;
const MAX_RATE = 100;
/** El costo promedio guarda más decimales que el precio. */
const COST_DECIMALS = 4;

const categories = defineResource<Schemas['Category']>({
  key: 'categories',
  path: '/categories/',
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

const taxes = defineResource<Schemas['Tax']>({
  key: 'taxes',
  path: '/taxes/',
  icon: 'percent-outline',
  title: t('catalog.taxes.title'),
  singular: t('catalog.taxes.singular'),
  permissions: {
    view: 'catalogo.impuesto.ver',
    create: 'catalogo.impuesto.crear',
    update: 'catalogo.impuesto.editar',
    deactivate: 'catalogo.impuesto.inactivar',
  },
  describe: (tax) => tax.name,
  searchPlaceholder: t('catalog.taxes.search'),
  columns: [
    { key: 'name', title: t('field.name'), value: (tax) => tax.name },
    {
      key: 'type',
      title: t('catalog.taxes.type'),
      value: (tax, { catalogs }) => catalogRow(catalogs, 'tax_types', tax.tax_type_id)?.name ?? '',
      hideOnCompact: true,
    },
    {
      key: 'rate',
      title: t('catalog.taxes.rate'),
      value: (tax) => formatRate(tax.rate),
      align: 'right',
    },
    {
      key: 'default',
      title: t('catalog.taxes.default'),
      value: (tax) => (tax.is_default ? t('common.yes') : ''),
      hideOnCompact: true,
    },
  ],
  fields: [
    { name: 'name', label: t('field.name'), type: 'text', required: true, maxLength: TAX_NAME_MAX },
    {
      name: 'tax_type_id',
      label: t('catalog.taxes.type'),
      type: 'select',
      required: true,
      options: { kind: 'catalog', name: 'tax_types' },
    },
    {
      name: 'rate',
      label: t('catalog.taxes.rate'),
      type: 'decimal',
      required: true,
      decimals: 4,
      min: 0,
      max: MAX_RATE,
      suffix: '%',
    },
    {
      name: 'is_default',
      label: t('catalog.taxes.default'),
      type: 'switch',
      helpText: t('catalog.taxes.defaultHelp'),
    },
  ],
});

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

const products = defineResource<Schemas['Product']>({
  key: 'products',
  path: '/products/',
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
  columns: [
    {
      key: 'image',
      title: t('catalog.products.imageColumn'),
      value: (product) => t('catalog.products.imageOf', { name: product.name }),
      image: (product) => product.image_url,
    },
    { key: 'name', title: t('field.name'), value: (product) => product.name },
    {
      key: 'sku',
      title: t('catalog.variants.sku'),
      value: (product) => (product.variants ?? []).map((variant) => variant.sku).join(', '),
      hideOnCompact: true,
    },
    {
      key: 'category',
      title: t('catalog.products.category'),
      value: (product) => product.category_name ?? '',
      hideOnCompact: true,
    },
    {
      key: 'unit',
      title: t('catalog.products.unit'),
      value: (product, { catalogs }) => catalogRow(catalogs, 'units', product.unit_id)?.name ?? '',
      hideOnCompact: true,
    },
    { key: 'price', title: t('catalog.variants.price'), value: priceRange, align: 'right' },
  ],
  fields: [
    {
      name: 'name',
      label: t('field.name'),
      type: 'text',
      required: true,
      maxLength: PRODUCT_NAME_MAX,
    },
    {
      name: 'image_url',
      label: t('catalog.products.image'),
      type: 'image',
      helpText: t('catalog.products.imageHelp'),
    },
    { name: 'description', label: t('field.description'), type: 'multiline' },
    {
      name: 'category',
      label: t('catalog.products.category'),
      type: 'select',
      options: { kind: 'resource', path: '/categories/' },
      quickCreate: {
        label: t('catalog.categories.new'),
        permission: 'catalogo.categoria.crear',
        maxLength: CATEGORY_NAME_MAX,
      },
    },
    {
      name: 'unit_id',
      label: t('catalog.products.unit'),
      type: 'select',
      required: true,
      options: { kind: 'catalog', name: 'units' },
    },
    {
      name: 'tax_ids',
      label: t('catalog.products.taxes'),
      type: 'multiselect',
      options: { kind: 'resource', path: '/taxes/' },
      helpText: t('catalog.products.taxesHelp'),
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
          name: 'sku',
          label: t('catalog.variants.sku'),
          type: 'text',
          required: true,
          maxLength: SKU_MAX,
        },
        {
          name: 'name',
          label: t('catalog.variants.name'),
          type: 'text',
          maxLength: VARIANT_NAME_MAX,
        },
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
    },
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
  resources: [products, variants, categories, taxes],
};
