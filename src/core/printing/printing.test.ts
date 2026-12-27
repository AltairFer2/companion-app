import type { PaperWidth } from '@/core/desktop';
import { PrintError } from '@/core/desktop';
import { createFakeDesktop } from '@/core/testing/desktop';

import { printErrorMessage } from './printErrorMessage';
import {
  DEFAULT_PRINTER_SETTINGS,
  printerSettingsKey,
  readPrinterSettings,
  writePrinterSettings,
} from './printerSettings';
import { testTicket } from './testTicket';
import { amountLines, PAPER_COLUMNS, printable, textLines, wrap } from './ticketText';

const texts = (lines: readonly { text: string }[]) => lines.map(({ text }) => text);

describe('el texto que la impresora puede escribir', () => {
  it('conserva el español completo', () => {
    const spanish = 'áéíóúüñ ÁÉÍÓÚÜÑ ¿Qué? ¡Sí! 1º 2ª 30° $5.00';
    expect(printable(spanish)).toBe(spanish);
    // La misma letra escrita como «n» más su tilde, como llega de algunos teclados.
    expect(printable('n\u0303')).toBe('ñ');
  });

  it.each([
    ['“Hola” ‘tú’', '"Hola" \'tú\''],
    ['A–B — C…', 'A-B - C...'],
    ['1\u00a0kg\nmás\tuno', '1 kg más uno'],
    ['20 €', '20 EUR'],
    ['Café ☕ 😀', 'Café ? ?'],
    ['sin\u200b\u00adcorte', 'sincorte'],
    ['orden\u001bp', 'orden?p'],
  ])('escribe %j como %j', (text, printed) => {
    expect(printable(text)).toBe(printed);
  });
});

describe('los renglones', () => {
  it('parte entre palabras y solo corta la que no cabe entera', () => {
    expect(wrap('uno dos  tres', 7)).toEqual(['uno dos', 'tres']);
    expect(wrap('a abcdefghij b', 4)).toEqual(['a', 'abcd', 'efgh', 'ij b']);
    expect(wrap('   ', 4)).toEqual([]);
  });

  it('cada renglón de un texto largo lleva el mismo estilo', () => {
    expect(textLines('uno dos', 3, { bold: true })).toEqual([
      { text: 'uno', bold: true },
      { text: 'dos', bold: true },
    ]);
  });

  it.each([58, 80] as PaperWidth[])('en %i mm el importe queda al borde derecho', (width) => {
    const columns = PAPER_COLUMNS[width];
    const long = 'Cuaderno profesional de raya con cien hojas y pasta dura';
    const lines = texts(amountLines(long, '$1,234.50', columns));

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)).toHaveLength(columns);
    expect(lines.at(-1)).toMatch(/ \$1,234\.50$/);
    // Nada de la descripción se pierde ni invade la columna del importe.
    expect(lines.join(' ').replace('$1,234.50', '').split(/\s+/).filter(Boolean).join(' ')).toBe(
      long,
    );
    lines.slice(0, -1).forEach((line) => expect(line.length).toBeLessThan(columns - 9));
  });

  it('un importe que no deja lugar va solo, a la derecha', () => {
    expect(amountLines('Total del día', '$123,456,789.00', 20, { bold: true })).toEqual([
      { text: 'Total del día', bold: true },
      { text: '$123,456,789.00', bold: true, align: 'right' },
    ]);
  });

  it('el papel de 58 mm lleva 32 letras y el de 80 mm, 48', () => {
    expect(PAPER_COLUMNS).toEqual({ 58: 32, 80: 48 });
  });
});

describe('el ticket de prueba', () => {
  it.each([58, 80] as PaperWidth[])('cabe en %i mm y enseña los acentos', (width) => {
    const ticket = testTicket(width);

    expect(ticket.width).toBe(width);
    ticket.lines.forEach(({ text }) => {
      expect(text.length).toBeLessThanOrEqual(PAPER_COLUMNS[width]);
      expect(printable(text)).toBe(text);
    });
    expect(texts(ticket.lines).join('\n')).toContain('áéíóú ÁÉÍÓÚ ñÑ');
    expect(texts(ticket.lines).join(' ')).toContain(`${width} mm`);
  });
});

describe('la impresora que recuerda el equipo', () => {
  it('de fábrica no hay ninguna, el papel es de 80 mm y se imprime al cobrar', async () => {
    const { secrets } = createFakeDesktop();

    await expect(readPrinterSettings(secrets, 'dev')).resolves.toEqual({
      printer: null,
      width: 80,
      autoPrint: true,
    });
  });

  it('se guarda por entorno y se lee igual', async () => {
    const { secrets, saved } = createFakeDesktop();
    const settings = { printer: 'Tickets', width: 58, autoPrint: false } as const;
    await writePrinterSettings(secrets, 'dev', settings);

    expect([...saved.keys()]).toEqual(['companion_dev_printer']);
    await expect(readPrinterSettings(secrets, 'dev')).resolves.toEqual(settings);
    await expect(readPrinterSettings(secrets, 'test')).resolves.toEqual(DEFAULT_PRINTER_SETTINGS);
  });

  it.each(['no es JSON', 'null', '{"printer":"","width":76,"autoPrint":"no"}', '{"printer":5}'])(
    'lo guardado como %j vale como lo de fábrica',
    async (stored) => {
      const { secrets, saved } = createFakeDesktop();
      saved.set(printerSettingsKey('dev'), stored);

      await expect(readPrinterSettings(secrets, 'dev')).resolves.toEqual(DEFAULT_PRINTER_SETTINGS);
    },
  );
});

describe('lo que se le dice a la persona', () => {
  it('cada falla tiene su mensaje y lo desconocido no enseña detalles', () => {
    const messages = [
      'printer_required',
      'printer_not_found',
      'printer_not_ready',
      'queue_failed',
      'invalid_ticket',
      'unknown',
    ] as const;
    const shown = messages.map((code) => printErrorMessage(new PrintError(code, 'detalle')));

    expect(new Set(shown).size).toBe(messages.length);
    expect(shown.join()).not.toContain('detalle');
    expect(printErrorMessage(new Error('otra'))).toBe(shown.at(-1));
  });
});
