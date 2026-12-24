import type { CommonPowerSyncDatabase } from '@powersync/common';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type { Schemas } from '@/core/api';
import type { LocalTable } from '@/core/sync';
import { newId, readPage, readRow, useLocalSource } from '@/core/sync';
import { resourceKeys } from '@/resources';

import { products } from '../catalog';
import type { PaymentMethod } from './payments';

/**
 * Lo que la venta necesita además del catálogo para calcular como la API: los
 * impuestos de cada producto y si los precios del negocio ya los incluyen. Todo
 * baja por sincronización y aquí solo se lee: la app no cambia estas tablas.
 */

const LOCAL_TAXES: LocalTable = {
  table: 'ope_impuesto',
  fields: { rate: { column: 'tasa', type: 'text' } },
};

const LOCAL_PRODUCT_TAXES: LocalTable = {
  table: 'ope_producto_impuesto',
  fields: {
    product_id: { column: 'id_producto_fk', type: 'text' },
    tax_id: { column: 'id_impuesto_fk', type: 'text' },
  },
};

/** Las propiedades del sistema con el valor que el negocio haya ajustado. */
const LOCAL_PROPERTIES: LocalTable = {
  table: 'sis_propiedad',
  fields: {
    key: { column: 'clave', type: 'text' },
    default_value: { column: 'valor_predeterminado', type: 'text' },
  },
  children: {
    overrides: {
      kind: 'rows',
      table: 'sis_propiedad_negocio',
      parentColumn: 'id_propiedad_fk',
      fields: { value: { column: 'valor', type: 'text' } },
    },
  },
};

export const SALE_LOCAL_TABLES: readonly LocalTable[] = [
  LOCAL_TAXES,
  LOCAL_PRODUCT_TAXES,
  LOCAL_PROPERTIES,
];

/**
 * Las presentaciones por su código, para buscar lo que entrega un lector. El
 * catálogo no tiene otro código que el SKU. La tabla ya baja como hija de los
 * productos: aquí solo se lee.
 */
const LOCAL_VARIANT_CODES: LocalTable = {
  table: 'ope_variante',
  fields: {
    sku: { column: 'sku', type: 'text' },
    product_id: { column: 'id_producto_fk', type: 'text' },
  },
};

/** Más coincidencias exactas que estas no se esperan: el SKU es único en el negocio. */
const CODE_MATCH_LIMIT = 20;

/** Ruta del recurso de formas de pago: con ella se localiza su tabla en el dispositivo. */
export const PAYMENT_METHODS_PATH = '/payment-methods/';

/** Un negocio tiene unas cuantas formas de pago: caben en una sola lectura. */
const PAYMENT_METHOD_LIMIT = 100;

/** Clave y valor como los usa la API en `modules/sales/services.py` y `modules/org`. */
const PRICES_INCLUDE_TAX = 'precios_incluyen_impuesto';
const TRUE_VALUE = 'si';

/** Un producto no trae más que unos cuantos impuestos. */
const PRODUCT_TAX_LIMIT = 50;

interface PropertyRow {
  default_value: string;
  overrides: { value: string }[];
}

/** Un producto como está hoy en el dispositivo, con las tasas de sus impuestos activos. */
export interface SaleProduct {
  product: Schemas['Product'];
  taxRates: string[];
}

async function readPricesIncludeTax(database: CommonPowerSyncDatabase): Promise<boolean | null> {
  const page = await readPage<PropertyRow>(database, LOCAL_PROPERTIES, {
    page: 1,
    pageSize: 1,
    filters: { key: PRICES_INCLUDE_TAX },
  });
  const property = page.results.at(0);
  if (!property) {
    return null;
  }
  return (property.overrides.at(0)?.value ?? property.default_value) === TRUE_VALUE;
}

async function readSaleProduct(
  database: CommonPowerSyncDatabase,
  local: LocalTable,
  productId: string,
): Promise<SaleProduct | null> {
  const product = await readRow<Schemas['Product']>(database, local, productId);
  if (!product) {
    return null;
  }
  const links = await readPage<{ tax_id: string }>(database, LOCAL_PRODUCT_TAXES, {
    page: 1,
    pageSize: PRODUCT_TAX_LIMIT,
    filters: { product_id: productId },
  });
  if (links.next !== null) {
    // Con una parte de los impuestos el total saldría mal: mejor no calcularlo.
    throw new Error(`El producto ${productId} tiene más impuestos de los que se leen.`);
  }
  // Un impuesto inactivo no está en el dispositivo y la API tampoco lo cobra.
  const taxes = await Promise.all(
    links.results.map((link) => readRow<{ rate: string }>(database, LOCAL_TAXES, link.tax_id)),
  );
  return { product, taxRates: taxes.flatMap((tax) => (tax ? [tax.rate] : [])) };
}

/**
 * Si los precios del catálogo ya incluyen impuesto. `null` cuando el dato
 * todavía no está en el dispositivo; `undefined` mientras se lee.
 */
export function usePricesIncludeTax(): boolean | null | undefined {
  const source = useLocalSource(products.path);
  return useQuery({
    queryKey: [...resourceKeys.all(LOCAL_PROPERTIES.table), PRICES_INCLUDE_TAX],
    queryFn: () => (source ? readPricesIncludeTax(source.database) : null),
    networkMode: 'always',
  }).data;
}

/**
 * Las formas de pago activas del negocio, leídas del dispositivo. `undefined`
 * mientras se leen o si la tabla todavía no está en el dispositivo.
 */
export function usePaymentMethods(): PaymentMethod[] | undefined {
  const source = useLocalSource(PAYMENT_METHODS_PATH);
  return (
    useQuery({
      queryKey: [...resourceKeys.all(PAYMENT_METHODS_PATH), 'charge'],
      queryFn: async () => {
        if (!source) {
          return null;
        }
        const page = await readPage<Schemas['PaymentMethod']>(source.database, source.local, {
          page: 1,
          pageSize: PAYMENT_METHOD_LIMIT,
        });
        return page.results.map((method) => ({
          id: method.id as string,
          name: method.name,
          typeId: method.payment_type_id,
        }));
      },
      networkMode: 'always',
    }).data ?? undefined
  );
}

/**
 * El identificador de la venta que se va a cobrar. Nace en el dispositivo, como
 * el de todo registro, y no cambia mientras el cobro siga abierto: reenviar la
 * venta con él no la duplica. `undefined` mientras se genera.
 */
export function useNewSaleId(): string | undefined {
  const database = useLocalSource(PAYMENT_METHODS_PATH)?.database;
  const [id, setId] = useState<string>();
  useEffect(() => {
    let open = true;
    if (database) {
      void newId(database).then((made) => {
        if (open) {
          setId((kept) => kept ?? made);
        }
      });
    }
    return () => {
      open = false;
    };
  }, [database]);
  return id;
}

/** Una presentación activa de un producto activo cuyo código es el buscado. */
export interface CodeMatch {
  variantId: string;
  product: Schemas['Product'];
}

async function readCodeMatches(
  database: CommonPowerSyncDatabase,
  local: LocalTable,
  code: string,
): Promise<CodeMatch[]> {
  // Igualdad exacta: un código parecido no es el producto.
  const page = await readPage<{ id: string; product_id: string }>(database, LOCAL_VARIANT_CODES, {
    page: 1,
    pageSize: CODE_MATCH_LIMIT,
    filters: { sku: code },
  });
  const matches = await Promise.all(
    page.results.map(async ({ id, product_id: productId }) => {
      // Sin producto activo la presentación no se vende, aunque siga en el dispositivo.
      const product = await readRow<Schemas['Product']>(database, local, productId);
      return product ? [{ variantId: id, product }] : [];
    }),
  );
  return matches.flat();
}

/**
 * Busca en el dispositivo a qué presentaciones corresponde un código leído.
 * `null` si el catálogo todavía no está en el dispositivo.
 */
export function useCodeLookup(): ((code: string) => Promise<CodeMatch[]>) | null {
  const source = useLocalSource(products.path);
  return source ? (code) => readCodeMatches(source.database, source.local, code) : null;
}

export interface SaleProducts {
  /** Por id: el producto, `null` si ya no está activo en el dispositivo, o nada si aún se lee. */
  byId: ReadonlyMap<string, SaleProduct | null>;
  failed: boolean;
}

/** Los productos del carrito como están ahora en el dispositivo, no como estaban al agregarlos. */
export function useSaleProducts(productIds: readonly string[]): SaleProducts {
  const source = useLocalSource(products.path);
  return useQueries({
    queries: productIds.map((id) => ({
      queryKey: [...resourceKeys.all(LOCAL_PRODUCT_TAXES.table), id],
      queryFn: () => (source ? readSaleProduct(source.database, source.local, id) : null),
      networkMode: 'always' as const,
    })),
    combine: (results) => ({
      byId: new Map(
        results.flatMap((result, index) =>
          result.data === undefined ? [] : [[productIds[index], result.data] as const],
        ),
      ),
      failed: results.some((result) => result.isError),
    }),
  });
}
