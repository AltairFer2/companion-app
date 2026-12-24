import type { SaleProduct } from './saleData';
import type { LineTotals, SaleTotals } from './saleTotals';
import { customerDiscount, grossAmount, lineTotals, saleTotals } from './saleTotals';

/**
 * El carrito de la venta en curso y lo que suma. Vive en la memoria de la
 * pantalla y no se guarda en el dispositivo: al cobrar, de él sale la venta que
 * se guarda con su precio y su descuento.
 */

export interface CartLine {
  variantId: string;
  productId: string;
  /** Como se llamaba al agregarla: es lo que se muestra si deja de estar disponible. */
  description: string;
  quantity: number;
}

export type CartAction =
  | { type: 'add'; line: Omit<CartLine, 'quantity'> }
  | { type: 'setQuantity'; variantId: string; quantity: number }
  | { type: 'remove'; variantId: string }
  | { type: 'clear' };

export const EMPTY_CART: readonly CartLine[] = [];

/** La API recibe la cantidad con tres decimales y no acepta menos que esto. */
export const QUANTITY_DECIMALS = 3;
export const MIN_QUANTITY = 0.001;
export const MAX_QUANTITY = 99_999_999_999.999;

export function cartReducer(lines: readonly CartLine[], action: CartAction): readonly CartLine[] {
  switch (action.type) {
    case 'add': {
      const { variantId } = action.line;
      // Agregar otra vez lo mismo suma una pieza a su partida.
      return lines.some((line) => line.variantId === variantId)
        ? lines.map((line) =>
            line.variantId === variantId ? { ...line, quantity: line.quantity + 1 } : line,
          )
        : [...lines, { ...action.line, quantity: 1 }];
    }
    case 'setQuantity':
      return lines.map((line) =>
        line.variantId === action.variantId ? { ...line, quantity: action.quantity } : line,
      );
    case 'remove':
      return lines.filter((line) => line.variantId !== action.variantId);
    case 'clear':
      return EMPTY_CART;
  }
}

/** Un dato sin el cual el total que se mostrara no sería el que cobra la API. */
export type MissingData = 'priceRule' | 'unavailable' | 'failed';

/** Una partida como se muestra: con el precio que el dispositivo tiene hoy. */
export interface CartRow {
  variantId: string;
  description: string;
  sku: string | null;
  quantity: number;
  /** Unidad del producto, del catálogo de unidades. */
  unitId: number | null;
  unitPrice: string | null;
  /** Cantidad por precio, antes de descuentos e impuestos. */
  amount: string | null;
  /** Lo que se le descuenta por el cliente de la venta; `null` mientras no se sabe. */
  discount: string | null;
  /** El producto o su presentación ya no están activos en el dispositivo. */
  available: boolean;
}

/** Una partida con lo que se cobra por ella: así se guarda en la venta. */
export interface ChargedLine {
  variantId: string;
  quantity: number;
  unitPrice: string;
  discount: string;
}

export interface CartSummary {
  rows: CartRow[];
  /** `null` mientras falte algo o se esté leyendo: nunca un total a medias. */
  totals: SaleTotals | null;
  missing: MissingData[];
}

export interface CartSummaryInput {
  lines: readonly CartLine[];
  /** Por id; sin entrada mientras se lee, `null` si el producto ya no está. */
  products: ReadonlyMap<string, SaleProduct | null>;
  productsFailed: boolean;
  /** `null` si el dispositivo no lo tiene; `undefined` mientras se lee. */
  pricesIncludeTax: boolean | null | undefined;
  /** Porcentaje de descuento del cliente, como está en el dispositivo; `undefined` mientras se lee. */
  customerRate: string | undefined;
}

/** El nombre de una presentación como lo arma la API al vender. */
export function variantDescription(productName: string, variantName?: string | null): string {
  return variantName ? `${productName} ${variantName}` : productName;
}

function quantityText(quantity: number): string {
  return quantity.toFixed(QUANTITY_DECIMALS);
}

interface PricedLine {
  row: CartRow;
  taxRates: readonly string[];
}

function priceLine(
  line: CartLine,
  entry: SaleProduct | null | undefined,
  customerRate: string | undefined,
): PricedLine {
  const variant = entry?.product.variants?.find((candidate) => candidate.id === line.variantId);
  if (!entry || !variant) {
    const row: CartRow = {
      variantId: line.variantId,
      description: line.description,
      sku: null,
      quantity: line.quantity,
      unitId: null,
      unitPrice: null,
      amount: null,
      discount: null,
      // Sin entrada todavía se está leyendo: no se da por perdido.
      available: entry === undefined,
    };
    return { row, taxRates: [] };
  }
  const quantity = quantityText(line.quantity);
  return {
    row: {
      variantId: line.variantId,
      description: variantDescription(entry.product.name, variant.name),
      sku: variant.sku ?? null,
      quantity: line.quantity,
      unitId: entry.product.unit_id ?? null,
      unitPrice: variant.price,
      amount: grossAmount(quantity, variant.price),
      discount:
        customerRate === undefined ? null : customerDiscount(quantity, variant.price, customerRate),
      available: true,
    },
    taxRates: entry.taxRates,
  };
}

function totalsOf(priced: readonly PricedLine[], pricesIncludeTax: boolean): SaleTotals | null {
  const lines: LineTotals[] = [];
  for (const { row, taxRates } of priced) {
    if (row.unitPrice === null || row.discount === null) {
      return null;
    }
    const totals = lineTotals(
      {
        quantity: quantityText(row.quantity),
        unitPrice: row.unitPrice,
        discount: row.discount,
        taxRates,
      },
      pricesIncludeTax,
    );
    if (!totals) {
      return null;
    }
    lines.push(totals);
  }
  return saleTotals(lines);
}

/** Las partidas con sus importes y, solo si no falta nada, los totales de la venta. */
export function summarizeCart(input: CartSummaryInput): CartSummary {
  const { pricesIncludeTax, customerRate } = input;
  const priced = input.lines.map((line) =>
    priceLine(line, input.products.get(line.productId), customerRate),
  );
  const rows = priced.map(({ row }) => row);
  const missing: MissingData[] = [];
  if (pricesIncludeTax === null) {
    missing.push('priceRule');
  }
  if (rows.some((row) => !row.available)) {
    missing.push('unavailable');
  }
  if (input.productsFailed) {
    missing.push('failed');
  }
  if (missing.length > 0 || typeof pricesIncludeTax !== 'boolean' || customerRate === undefined) {
    return { rows, totals: null, missing };
  }
  const totals = totalsOf(priced, pricesIncludeTax);
  // Todo se leyó y aun así no hay total: la API rechazaría esta venta.
  const reading = rows.some((row) => row.unitPrice === null);
  return { rows, totals, missing: totals || reading ? [] : ['failed'] };
}

/**
 * Las partidas con el precio y el descuento que se cobran, o `null` si a alguna
 * le falta: una venta así no se guarda.
 */
export function chargedLines(rows: readonly CartRow[]): ChargedLine[] | null {
  const lines: ChargedLine[] = [];
  for (const { variantId, quantity, unitPrice, discount } of rows) {
    if (unitPrice === null || discount === null) {
      return null;
    }
    lines.push({ variantId, quantity, unitPrice, discount });
  }
  return lines;
}
