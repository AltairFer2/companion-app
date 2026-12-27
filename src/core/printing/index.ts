/** Los tickets impresos: cómo se acomodan en el papel y con qué impresora salen. */
export { printErrorMessage } from './printErrorMessage';
export type { PrinterSettings } from './printerSettings';
export {
  DEFAULT_PRINTER_SETTINGS,
  readPrinterSettings,
  writePrinterSettings,
} from './printerSettings';
export { testTicket } from './testTicket';
export { amountLines, PAPER_COLUMNS, separatorLine, textLines } from './ticketText';
