import type { PaperWidth, Ticket } from '@/core/desktop';
import { t } from '@/core/i18n';

import { amountLines, PAPER_COLUMNS, separatorLine, textLines } from './ticketText';

/** El ticket de prueba: enseña el ancho, los acentos y la letra grande. */
export function testTicket(width: PaperWidth): Ticket {
  const columns = PAPER_COLUMNS[width];
  return {
    width,
    lines: [
      ...textLines(t('printing.test.title'), columns, { align: 'center', bold: true, tall: true }),
      ...textLines(t('printing.test.body', { width }), columns, { align: 'center' }),
      separatorLine(columns),
      ...textLines(t('printing.test.letters'), columns),
      ...amountLines(t('printing.test.sample'), '$1,234.50', columns),
      separatorLine(columns),
    ],
  };
}
