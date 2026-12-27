import type { PaperWidth } from '@/core/desktop';
import { PAPER_COLUMNS } from '@/core/printing';

import type { SaleTicketData } from './saleTicket';
import { saleReference, saleTicket } from './saleTicket';

const SALE: SaleTicketData = {
  saleId: '0b9c2f4e-1111-4222-8333-abcdef123456',
  folio: 'A-000001',
  occurredAt: '2026-12-26T14:05:00',
  business: 'Papelería Ñandú',
  branch: 'Centro',
  customer: 'José Peña',
  lines: [
    { description: 'Lápiz', quantity: '2.0000', unitPrice: '4.0000', total: '8.00' },
    {
      description: 'Cuaderno profesional de raya con cien hojas y pasta dura',
      quantity: '1.5000',
      unitPrice: '100.0000',
      total: '150.00',
    },
  ],
  subtotal: '146.21',
  discount: '10.00',
  tax: '21.79',
  total: '158.00',
  payments: [
    { method: 'Efectivo', amount: '100.00' },
    { method: 'Tarjeta', amount: '60.00' },
  ],
  change: '2.00',
};

const textOf = (sale: SaleTicketData, width: PaperWidth = 80) =>
  saleTicket(sale, width)
    .lines.map(({ text }) => text)
    .join('\n');

/** El renglón con ese dato, sin el espacio que lo separa del importe. */
const row = (text: string, start: string) =>
  text
    .split('\n')
    .find((line) => line.startsWith(start))
    ?.replace(/ {2,}/, ' … ');

describe('el ticket de una venta', () => {
  it('en 58 mm queda exactamente así', () => {
    expect(textOf(SALE, 58).split('\n')).toEqual([
      'Papelería Ñandú',
      'Centro',
      '--------------------------------',
      'Folio A-000001',
      '26/12/2026, 14:05',
      'Cliente: José Peña',
      '--------------------------------',
      'Lápiz',
      '2 x $4.00                  $8.00',
      'Cuaderno profesional de raya con',
      'cien hojas y pasta dura',
      '1.5 x $100.00            $150.00',
      '--------------------------------',
      'Subtotal                 $146.21',
      'Descuento                 $10.00',
      'Impuestos                 $21.79',
      'Total                    $158.00',
      'Efectivo                 $100.00',
      'Tarjeta                   $60.00',
      'Cambio                     $2.00',
      '--------------------------------',
      'Gracias por su compra.',
    ]);
  });

  it.each([58, 80] as PaperWidth[])('ningún renglón se pasa del papel de %i mm', (width) => {
    const ticket = saleTicket({ ...SALE, business: 'Ñ'.repeat(90) }, width);

    expect(ticket.width).toBe(width);
    ticket.lines.forEach(({ text }) =>
      expect(text.length).toBeLessThanOrEqual(PAPER_COLUMNS[width]),
    );
  });

  it('destaca el negocio, el folio y el total', () => {
    const { lines } = saleTicket(SALE, 80);

    expect(lines[0]).toEqual({
      text: 'Papelería Ñandú',
      align: 'center',
      bold: true,
      tall: true,
    });
    expect(lines.find(({ text }) => text.startsWith('Folio'))).toMatchObject({ bold: true });
    expect(lines.find(({ text }) => text.startsWith('Total'))).toMatchObject({
      bold: true,
      tall: true,
    });
  });

  it('sin folio dice que está pendiente y da una referencia corta', () => {
    const text = textOf({ ...SALE, folio: null });

    expect(text).toContain('Folio pendiente\nReferencia: EF123456');
    expect(text).not.toContain('A-000001');
    expect(textOf(SALE)).not.toContain('Referencia');
    expect(saleReference(SALE.saleId)).toBe('EF123456');
  });

  it('no imprime lo que la venta no tiene', () => {
    const text = textOf({
      ...SALE,
      branch: null,
      customer: null,
      discount: '0.00',
      tax: '0.00',
      change: '0.00',
    });

    for (const absent of ['Centro', 'Cliente', 'Subtotal', 'Descuento', 'Impuestos', 'Cambio']) {
      expect(text).not.toContain(absent);
    }
    expect(row(text, 'Total')).toBe('Total … $158.00');
  });

  it('con solo impuestos o solo descuento conserva el subtotal', () => {
    expect(row(textOf({ ...SALE, discount: '0.00' }), 'Subtotal')).toBe('Subtotal … $146.21');
    expect(row(textOf({ ...SALE, tax: '0.00' }), 'Subtotal')).toBe('Subtotal … $146.21');
  });
});
