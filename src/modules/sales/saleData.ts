import type { CommonPowerSyncDatabase } from '@powersync/common';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import type { ApiClient, Schemas } from '@/core/api';
import { ApiError } from '@/core/api';
import { useApi } from '@/core/auth';
import type { KeptRejection, LocalTable } from '@/core/sync';
import {
  createRow,
  markAttended,
  newId,
  readPage,
  readRow,
  readUnsyncedIds,
  retryRejected,
  unattendedRejections,
  useLocalSource,
  useSyncStatus,
} from '@/core/sync';
import { resourceKeys } from '@/resources';

import { products } from '../catalog';
import { CUSTOMER_DISCOUNT_FIELDS, customers } from '../customers';
import type { PaymentMethod } from './payments';
import type { SaleBody } from './saleRequest';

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

const SALES_TABLE = 'ope_venta';

/** Los envíos por WhatsApp del ticket de cada venta. */
export const DELIVERIES_TABLE = 'ope_envio_ticket';

/** Ruta del recurso de ventas: con ella se localiza su tabla en el dispositivo. */
export const SALES_PATH = '/sales/';

/**
 * La venta como se guarda al cobrar y como sube por la cola: con el precio y el
 * descuento de cada partida, sus pagos, la hora del dispositivo y el total que se
 * cobró (en la columna del total, que al bajar trae el del servidor). Lo que la
 * API rechaza se guarda completo: una venta ya cobrada no puede irse con un aviso.
 *
 * El plazo de lo que se va a crédito sube anidado con la venta y la API no lo
 * devuelve con ella: queda en el crédito del cliente. Aquí vive en columnas que
 * solo existen en el dispositivo, lo que tarda la venta en subir.
 *
 * Lo demás lo pone el servidor y llega al bajar la venta: el folio, el estado,
 * el desglose del total, la cancelación y, en cada partida, su descripción y
 * sus importes, además de los envíos de su ticket. Solo se lee, para el
 * historial; nunca sube. La tabla se declara una sola vez: la usan el cobro y el
 * historial.
 */
export const LOCAL_SALES: LocalTable = {
  table: SALES_TABLE,
  fields: {
    customer_id: { column: 'id_cliente_fk', type: 'text', omitWhenNull: true },
    occurred_at: { column: 'ocurrida_en', type: 'text' },
    expected_total: { column: 'total', type: 'text' },
  },
  readOnly: {
    folio: { column: 'folio', type: 'text' },
    state_id: { column: 'id_estado_venta_fk', type: 'integer' },
    subtotal: { column: 'subtotal', type: 'text' },
    discount_total: { column: 'total_descuento', type: 'text' },
    tax_total: { column: 'total_impuesto', type: 'text' },
    paid_total: { column: 'total_pagado', type: 'text' },
    change: { column: 'cambio', type: 'text' },
    cancelled_at: { column: 'cancelada_en', type: 'text' },
    cancellation_reason: { column: 'motivo_cancelacion', type: 'text' },
  },
  writeOnly: {
    credit_terms: {
      fields: {
        term_type_id: { column: 'local_credito_tipo_plazo', type: 'integer' },
        number_of_payments: {
          column: 'local_credito_numero_pagos',
          type: 'integer',
          omitWhenNull: true,
        },
        frequency_id: { column: 'local_credito_frecuencia', type: 'integer', omitWhenNull: true },
        deadline: { column: 'local_credito_fecha_limite', type: 'text', omitWhenNull: true },
        rate: { column: 'local_credito_tasa', type: 'text', omitWhenNull: true },
      },
    },
  },
  search: ['folio'],
  // La más reciente primero, por el momento en que se cobró.
  order: { field: 'occurred_at', descending: true, instant: true },
  lookups: {
    customer_name: { table: 'ope_cliente', key: 'id_cliente_fk', column: 'nombre' },
  },
  children: {
    lines: {
      kind: 'rows',
      table: 'ope_venta_partida',
      parentColumn: 'id_venta_fk',
      fields: {
        variant_id: { column: 'id_variante_fk', type: 'text' },
        quantity: { column: 'cantidad', type: 'text' },
        unit_price: { column: 'precio_unitario', type: 'text' },
        discount: { column: 'importe_descuento', type: 'text' },
      },
      readOnly: {
        description: { column: 'descripcion', type: 'text' },
        tax: { column: 'importe_impuesto', type: 'text' },
        total: { column: 'importe', type: 'text' },
      },
    },
    payments: {
      kind: 'rows',
      table: 'ope_venta_pago',
      parentColumn: 'id_venta_fk',
      fields: {
        payment_method: { column: 'id_metodo_pago_fk', type: 'text' },
        amount: { column: 'importe', type: 'text' },
        reference: { column: 'referencia', type: 'text', omitWhenNull: true },
      },
      lookups: {
        method_name: { table: 'ope_metodo_pago', key: 'id_metodo_pago_fk', column: 'nombre' },
      },
    },
    deliveries: {
      kind: 'rows',
      table: DELIVERIES_TABLE,
      parentColumn: 'id_venta_fk',
      serverOnly: true,
      fields: {
        state_id: { column: 'id_estado_envio_fk', type: 'integer' },
        omission_reason_id: { column: 'id_motivo_omision_fk', type: 'integer' },
        is_manual: { column: 'es_manual', type: 'boolean' },
        is_simulated: { column: 'es_simulado', type: 'boolean' },
        sent_at: { column: 'enviado_en', type: 'text' },
      },
      lookups: {
        state_name: { table: 'cat_estado_envio', key: 'id_estado_envio_fk', column: 'nombre' },
        omission_reason: {
          table: 'cat_motivo_omision',
          key: 'id_motivo_omision_fk',
          column: 'nombre',
        },
      },
    },
  },
  keepsRejections: true,
};

/** Las ventas no van aquí: su tabla entra al dispositivo con el recurso del historial. */
export const SALE_LOCAL_TABLES: readonly LocalTable[] = [
  LOCAL_TAXES,
  LOCAL_PRODUCT_TAXES,
  LOCAL_PROPERTIES,
];

/** El folio de una venta que ya bajó. La tabla la declara `LOCAL_SALES`: aquí solo se lee. */
const LOCAL_SALE_FOLIOS: LocalTable = {
  table: SALES_TABLE,
  fields: { folio: { column: 'folio', type: 'text' } },
};

/**
 * Con qué se calcula el descuento de un cliente. La tabla la declara Clientes,
 * que de ella solo muestra el nombre: aquí solo se lee.
 */
const LOCAL_CUSTOMER_DISCOUNTS: LocalTable = {
  table: 'ope_cliente',
  fields: CUSTOMER_DISCOUNT_FIELDS,
};

const NO_DISCOUNT = '0';
const NO_REJECTIONS: readonly KeptRejection[] = [];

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

interface CustomerDiscount {
  is_vip: boolean | null;
  discount_rate: string | null;
}

/**
 * El porcentaje que se descuenta al cliente de la venta, con lo que el
 * dispositivo tiene de él: el suyo si es VIP y cero si no. Un cliente dado de
 * alta sin conexión todavía no trae esos datos y cuenta sin descuento.
 * `undefined` mientras se lee.
 */
export function useCustomerRate(customerId: string | null): string | undefined {
  const source = useLocalSource(customers.path);
  const saved = useQuery({
    queryKey: [...resourceKeys.all(customers.path), 'discount', customerId],
    queryFn: () =>
      source && customerId
        ? readRow<CustomerDiscount>(source.database, LOCAL_CUSTOMER_DISCOUNTS, customerId)
        : null,
    enabled: customerId !== null,
    networkMode: 'always',
  });
  if (customerId === null) {
    return NO_DISCOUNT;
  }
  if (saved.isPending || saved.isError) {
    return undefined;
  }
  const { is_vip: isVip, discount_rate: rate } = saved.data ?? {};
  return isVip === true && rate ? rate : NO_DISCOUNT;
}

/** Ruta de las cuentas de crédito: la de un cliente se pide con su id. */
const CREDIT_ACCOUNTS_PATH = '/credit-accounts/';
const NOT_FOUND = 404;

type CreditAccount = Schemas['CreditAccount'];

/**
 * La cuenta de crédito de un cliente como está ahora en el servidor, o `null` si
 * no tiene el crédito activo. Lo que debe no baja al dispositivo: solo se sabe
 * preguntando.
 */
export async function readCreditAccount(
  api: ApiClient,
  customerId: string,
): Promise<CreditAccount | null> {
  try {
    return await api.get<CreditAccount>(`${CREDIT_ACCOUNTS_PATH}${customerId}/`);
  } catch (error) {
    if (error instanceof ApiError && error.status === NOT_FOUND) {
      return null;
    }
    throw error;
  }
}

/** Lo que se sabe del crédito del cliente de la venta. */
export type CreditAccountState =
  /** No se ha pedido: no hay pago a crédito o no hay cliente. */
  | { kind: 'idle' }
  /** Sin conexión no se puede saber lo que debe. */
  | { kind: 'offline' }
  | { kind: 'loading' }
  /** El cliente no tiene el crédito activo. */
  | { kind: 'notEnabled' }
  | { kind: 'failed' }
  | { kind: 'ready'; account: CreditAccount };

export interface CreditAccountQuery {
  state: CreditAccountState;
  /** Vuelve a pedir la cuenta, y entrega lo que llegó. */
  refresh: () => Promise<void>;
}

/**
 * La cuenta de crédito del cliente, pedida a la API cada vez que hace falta y
 * sin guardarla: lo que debía hace un momento no sirve para venderle ahora.
 */
export function useCreditAccount(customerId: string | null, wanted: boolean): CreditAccountQuery {
  const api = useApi();
  const connected = useSyncStatus()?.connected ?? false;
  const asked = wanted && customerId !== null;
  const query = useQuery({
    queryKey: ['sale-credit-account', customerId],
    queryFn: () => readCreditAccount(api, customerId as string),
    enabled: asked && connected,
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const refresh = async () => {
    await query.refetch();
  };
  if (!asked) {
    return { state: { kind: 'idle' }, refresh };
  }
  if (!connected) {
    return { state: { kind: 'offline' }, refresh };
  }
  if (query.isFetching || query.isPending) {
    return { state: { kind: 'loading' }, refresh };
  }
  if (query.isError) {
    return { state: { kind: 'failed' }, refresh };
  }
  return {
    state: query.data ? { kind: 'ready', account: query.data } : { kind: 'notEnabled' },
    refresh,
  };
}

function useRefreshSales(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: resourceKeys.all(SALES_PATH) });
}

/**
 * Guarda una venta cobrada en el dispositivo, con sus partidas y sus pagos en una
 * sola transacción: de ahí sube sola por la cola, haya o no conexión al cobrar.
 * `null` si la tabla de ventas todavía no está en el dispositivo.
 */
export function useRecordSale(): ((id: string, sale: SaleBody) => Promise<void>) | null {
  const source = useLocalSource(SALES_PATH);
  const refresh = useRefreshSales();
  return source
    ? async (id, sale) => {
        await createRow(source.database, source.local, id, sale);
        await refresh();
      }
    : null;
}

/** El folio que el servidor asignó a una venta, o `null` mientras no baja con él. */
export function useSaleFolio(saleId: string): string | null {
  const source = useLocalSource(SALES_PATH);
  return (
    useQuery({
      queryKey: [...resourceKeys.all(SALES_PATH), 'folio', saleId],
      queryFn: async () => {
        const sale = source
          ? await readRow<{ folio: string | null }>(source.database, LOCAL_SALE_FOLIOS, saleId)
          : null;
        return sale?.folio ?? null;
      },
      networkMode: 'always',
    }).data ?? null
  );
}

/** Las ventas que el servidor rechazó y nadie ha atendido, de la más antigua a la más reciente. */
export function useUnattendedSales(): readonly KeptRejection[] {
  const source = useLocalSource(SALES_PATH);
  return (
    useQuery({
      queryKey: [...resourceKeys.all(SALES_PATH), 'unattended'],
      queryFn: () => (source ? unattendedRejections(source.database, source.local) : []),
      networkMode: 'always',
    }).data ?? NO_REJECTIONS
  );
}

/**
 * Cuántas ventas cobradas aquí esperan subir: todavía no bajan del servidor con
 * su folio. Las que rechazó no cuentan: esas están por atender.
 */
export function useSalesToUpload(): number {
  const source = useLocalSource(SALES_PATH);
  const unattended = useUnattendedSales();
  const waiting = useQuery({
    queryKey: [...resourceKeys.all(SALES_PATH), 'toUpload'],
    queryFn: () => (source ? readUnsyncedIds(source.database, source.local) : []),
    networkMode: 'always',
  }).data;
  const rejected = new Set(unattended.map((rejection) => rejection.id));
  return (waiting ?? []).filter((id) => !rejected.has(id)).length;
}

export interface UnattendedActions {
  /** Vuelve a poner la venta en la cola, con el mismo identificador. */
  retry: (rejection: KeptRejection) => Promise<void>;
  /** La da por atendida: su constancia se conserva. */
  attend: (rejection: KeptRejection) => Promise<void>;
}

/** Lo que se puede hacer con una venta rechazada. `null` sin la tabla de ventas en el dispositivo. */
export function useUnattendedActions(): UnattendedActions | null {
  const source = useLocalSource(SALES_PATH);
  const refresh = useRefreshSales();
  return source
    ? {
        retry: async (rejection) => {
          await retryRejected(source.database, source.local, rejection);
          await refresh();
        },
        attend: async (rejection) => {
          await markAttended(source.database, rejection.note);
          await refresh();
        },
      }
    : null;
}
