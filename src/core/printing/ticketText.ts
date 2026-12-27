import type { PaperWidth, TicketLine } from '@/core/desktop';

/**
 * Cómo se acomoda un texto en el papel de una impresora térmica: cuántas letras
 * caben, cuáles existen y dónde se parte. Rust rechaza el ticket que no cumpla.
 */

/** Letras por renglón. Las mismas que admite `desktop/src-tauri/src/escpos.rs`. */
export const PAPER_COLUMNS: Record<PaperWidth, number> = { 58: 32, 80: 48 };

/** Con menos espacio que este junto al importe, la descripción va en su propio renglón. */
const MIN_LABEL_COLUMNS = 12;

/** Signos comunes que la impresora no tiene, y con qué se escriben. */
const SUBSTITUTES: readonly [RegExp, string][] = [
  [/[\u200b-\u200d\u2060\ufe0f\ufeff\u00ad]/g, ''],
  [/\s/g, ' '],
  [/[“”„]/g, '"'],
  [/[‘’‚]/g, "'"],
  [/[‐‑‒–—−]/g, '-'],
  [/…/g, '...'],
  [/•/g, '*'],
  [/€/g, 'EUR'],
  // Fuera del español y los demás idiomas de Europa occidental no hay letra que poner.
  [/[^ -~¡-ÿ]/gu, '?'],
];

/** El texto solo con letras que la impresora tiene. Los acentos y la eñe se conservan. */
export function printable(text: string): string {
  return SUBSTITUTES.reduce(
    (result, [pattern, substitute]) => result.replace(pattern, substitute),
    text.normalize('NFC'),
  );
}

/** Parte el texto en renglones, sin cortar palabras salvo la que no cabe entera. */
export function wrap(text: string, columns: number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of printable(text).split(' ').filter(Boolean)) {
    if (row && row.length + 1 + word.length <= columns) {
      row = `${row} ${word}`;
      continue;
    }
    if (row) {
      rows.push(row);
    }
    row = word;
    while (row.length > columns) {
      rows.push(row.slice(0, columns));
      row = row.slice(columns);
    }
  }
  return row ? [...rows, row] : rows;
}

/** Un texto en los renglones que necesite, todos con el mismo estilo. */
export function textLines(
  text: string,
  columns: number,
  style: Omit<TicketLine, 'text'> = {},
): TicketLine[] {
  return wrap(text, columns).map((row) => ({ ...style, text: row }));
}

/** Un dato a la izquierda y su importe a la derecha, que nunca se corta. */
export function amountLines(
  label: string,
  amount: string,
  columns: number,
  style: Omit<TicketLine, 'text' | 'align'> = {},
): TicketLine[] {
  const value = printable(amount);
  const labelColumns = columns - value.length - 1;
  if (labelColumns < MIN_LABEL_COLUMNS) {
    return [
      ...textLines(label, columns, style),
      ...textLines(value, columns, { ...style, align: 'right' }),
    ];
  }
  const rows = wrap(label, labelColumns);
  const last = rows.pop() ?? '';
  return [...rows, last.padEnd(columns - value.length) + value].map((text) => ({
    ...style,
    text,
  }));
}

export function separatorLine(columns: number): TicketLine {
  return { text: '-'.repeat(columns) };
}
