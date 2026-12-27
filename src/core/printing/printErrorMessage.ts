import type { PrintErrorCode } from '@/core/desktop';
import { PrintError } from '@/core/desktop';
import { t } from '@/core/i18n';

const MESSAGES: Record<PrintErrorCode, string> = {
  printer_required: t('printing.error.required'),
  printer_not_found: t('printing.error.notFound'),
  printer_not_ready: t('printing.error.notReady'),
  queue_failed: t('printing.error.queue'),
  invalid_ticket: t('printing.error.invalid'),
  unknown: t('printing.error.unknown'),
};

/** Qué decirle a la persona cuando la impresora o el cajón fallan. */
export function printErrorMessage(error: unknown): string {
  return MESSAGES[error instanceof PrintError ? error.code : 'unknown'];
}
