/**
 * Cálculo de una venta con la aritmética de `modules/sales/totals.py` de
 * companion-api: importes de cada partida, impuestos y totales, redondeados a
 * centavos con la mitad hacia arriba. La API vuelve a calcular todo al registrar
 * la venta; aquí se calcula para mostrarlo antes, y tiene que dar lo mismo.
 *
 * Los importes entran y salen como texto decimal, igual que en la API. Por
 * dentro son enteros (`bigint`): ningún paso usa punto flotante.
 */

export interface LineInput {
  quantity: string;
  unitPrice: string;
  /** Importe que se descuenta de la partida, no un porcentaje. */
  discount: string;
  /** Tasas, en porcentaje, de los impuestos del producto. */
  taxRates: readonly string[];
}

/** `base` es el importe sin impuestos y ya con el descuento; `total`, lo que se cobra. */
export interface LineTotals {
  discount: string;
  base: string;
  tax: string;
  total: string;
}

export interface SaleTotals {
  /** Como lo guarda la API: sin impuestos y con el descuento ya restado. */
  subtotal: string;
  /**
   * El que se le muestra a quien cobra: menos el descuento y más los impuestos
   * da el total. Con `subtotal`, el descuento parecería no restarse.
   */
  subtotalBeforeDiscount: string;
  discount: string;
  tax: string;
  total: string;
}

/** Un número exacto: `value / scale`, con `scale` potencia de diez. */
interface Exact {
  value: bigint;
  scale: bigint;
}

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;
const CENTS = 100n;
const PERCENT = 100n;
const CENT_DIGITS = 2;

/** Lee un decimal no negativo como lo entrega la API: `16.0000`. */
function exact(text: string): Exact {
  const parts = DECIMAL.exec(text);
  if (!parts) {
    throw new RangeError(`No es un importe decimal: «${text}»`);
  }
  const decimals = parts[2] ?? '';
  // La escala se arma como texto: al compilar, `**` puede convertirse en
  // `Math.pow`, que no acepta enteros grandes.
  return {
    value: BigInt(parts[1] + decimals),
    scale: BigInt(`1${'0'.repeat(decimals.length)}`),
  };
}

function times(left: Exact, right: Exact): Exact {
  return { value: left.value * right.value, scale: left.scale * right.scale };
}

function plus(left: Exact, right: Exact): Exact {
  return {
    value: left.value * right.scale + right.value * left.scale,
    scale: left.scale * right.scale,
  };
}

/**
 * `to_cents` del servidor para `numerator / denominator`: en centavos, la mitad
 * sube. Los importes de una venta nunca son negativos.
 */
function toCents(numerator: bigint, denominator: bigint): bigint {
  return (2n * numerator * CENTS + denominator) / (2n * denominator);
}

function centsOf(amount: Exact): bigint {
  return toCents(amount.value, amount.scale);
}

/** Un importe decimal no negativo, en centavos enteros. */
export function amountCents(amount: string): bigint {
  return centsOf(exact(amount));
}

/**
 * El subtotal que se muestra de una venta ya registrada. El que guarda la API
 * trae restado el descuento: se le suma para que subtotal menos descuento más
 * impuestos dé el total, igual que en el carrito (`subtotalBeforeDiscount`).
 */
export function shownSubtotal(subtotal: string, discount: string): string {
  return centsText(amountCents(subtotal) + amountCents(discount));
}

/** Centavos enteros como el importe decimal que usa la API: `1250n` → `12.50`. */
export function centsText(cents: bigint): string {
  return `${cents / CENTS}.${String(cents % CENTS).padStart(CENT_DIGITS, '0')}`;
}

function grossCents(quantity: string, unitPrice: string): bigint {
  return centsOf(times(exact(quantity), exact(unitPrice)));
}

/** Cantidad por precio, antes de descuentos e impuestos. */
export function grossAmount(quantity: string, unitPrice: string): string {
  return centsText(grossCents(quantity, unitPrice));
}

/**
 * El descuento que la API aplica a una partida sin descuento propio cuando el
 * cliente tiene un porcentaje: sobre cantidad por precio, sin redondear antes.
 */
export function customerDiscount(quantity: string, unitPrice: string, rate: string): string {
  const discounted = times(times(exact(quantity), exact(unitPrice)), exact(rate));
  return centsText(toCents(discounted.value, discounted.scale * PERCENT));
}

/**
 * Importes de una partida, o `null` si el descuento es mayor que su importe
 * (la API rechaza esa venta).
 *
 * Si los precios ya incluyen impuesto, el impuesto se extrae del importe; si
 * no, se suma encima.
 */
export function lineTotals(line: LineInput, pricesIncludeTax: boolean): LineTotals | null {
  const gross = grossCents(line.quantity, line.unitPrice);
  const discount = centsOf(exact(line.discount));
  if (discount > gross) {
    return null;
  }
  const charged = gross - discount;
  if (line.taxRates.length === 0) {
    return asText(discount, charged, 0n);
  }
  const rate = line.taxRates.map(exact).reduce(plus);
  if (pricesIncludeTax) {
    // base = cobrado × 100 / (100 + tasa); lo cobrado está en centavos y son cobrado / 100 pesos.
    const base = toCents(charged * rate.scale, PERCENT * rate.scale + rate.value);
    return asText(discount, base, charged - base);
  }
  // impuesto = base × tasa / 100, con la base en centavos.
  const tax = toCents(charged * rate.value, CENTS * PERCENT * rate.scale);
  return asText(discount, charged, tax);
}

function asText(discount: bigint, base: bigint, tax: bigint): LineTotals {
  return {
    discount: centsText(discount),
    base: centsText(base),
    tax: centsText(tax),
    total: centsText(base + tax),
  };
}

/** Totales de la venta: la suma de sus partidas. */
export function saleTotals(lines: readonly LineTotals[]): SaleTotals {
  const sum = (amount: (line: LineTotals) => string) =>
    lines.reduce((total, line) => total + centsOf(exact(amount(line))), 0n);
  const subtotal = sum((line) => line.base);
  const discount = sum((line) => line.discount);
  return {
    subtotal: centsText(subtotal),
    subtotalBeforeDiscount: centsText(subtotal + discount),
    discount: centsText(discount),
    tax: centsText(sum((line) => line.tax)),
    total: centsText(sum((line) => line.total)),
  };
}
