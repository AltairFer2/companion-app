import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { getConfig } from '@/core/config';
import type { DesktopBridge, PaperWidth } from '@/core/desktop';
import { getDesktop } from '@/core/desktop';
import { t } from '@/core/i18n';
import type { PrinterSettings } from '@/core/printing';
import {
  DEFAULT_PRINTER_SETTINGS,
  printErrorMessage,
  readPrinterSettings,
  testTicket,
  writePrinterSettings,
} from '@/core/printing';
import {
  Banner,
  Button,
  Card,
  FormField,
  Row,
  SegmentedControl,
  Select,
  Switch,
  useToast,
} from '@/ui';

const WIDTHS: { value: `${PaperWidth}`; label: string }[] = [
  { value: '58', label: t('printing.width58') },
  { value: '80', label: t('printing.width80') },
];

/** Lo que recuerda el equipo. `busy` mientras se lee o se guarda: un cambio a la vez. */
function usePrinterSettings({ secrets }: DesktopBridge) {
  const { env } = getConfig();
  const { showToast } = useToast();
  const [settings, setSettings] = useState(DEFAULT_PRINTER_SETTINGS);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let current = true;
    void readPrinterSettings(secrets, env).then((saved) => {
      if (current) {
        setSettings(saved);
        setBusy(false);
      }
    });
    return () => {
      current = false;
    };
  }, [secrets, env]);

  async function save(changes: Partial<PrinterSettings>) {
    const next = { ...settings, ...changes };
    setBusy(true);
    try {
      await writePrinterSettings(secrets, env, next);
      setSettings(next);
    } catch {
      showToast({ message: t('printing.notSaved'), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }

  return { settings, busy, save };
}

function PrinterForm({ desktop }: { desktop: DesktopBridge }) {
  const { ticketPrinter } = desktop;
  const { settings, busy, save } = usePrinterSettings(desktop);
  const { showToast } = useToast();
  const [testing, setTesting] = useState(false);
  const printers = useQuery({
    queryKey: ['ticket-printers'],
    queryFn: () => ticketPrinter.list(),
    retry: false,
  });
  const { printer, width, autoPrint } = settings;
  const names = printers.data ?? [];
  const isMissing = printer !== null && printers.isSuccess && !names.includes(printer);
  const blocked = printer === null || busy || testing;

  async function test(send: (chosen: string) => Promise<void>, doneMessage: string) {
    if (printer === null) {
      return;
    }
    setTesting(true);
    try {
      await send(printer);
      showToast({ message: doneMessage, tone: 'success' });
    } catch (error) {
      showToast({ message: printErrorMessage(error), tone: 'danger' });
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card gap="md" padding="lg" title={t('printing.title')}>
      {printers.isError ? (
        <Banner
          actionLabel={t('common.retry')}
          message={t('printing.listFailed')}
          onAction={() => void printers.refetch()}
          tone="danger"
        />
      ) : null}
      {isMissing ? <Banner message={t('printing.missing', { printer })} tone="warning" /> : null}
      <Select
        clearable
        disabled={busy}
        helpText={t('printing.printerHelp')}
        label={t('printing.printer')}
        onChange={(chosen) => void save({ printer: chosen })}
        options={[...new Set([...names, ...(printer === null ? [] : [printer])])].map((name) => ({
          value: name,
          label: name,
        }))}
        placeholder={t('printing.noPrinter')}
        value={printer}
      />
      <FormField helpText={t('printing.widthHelp')} label={t('printing.width')}>
        <SegmentedControl
          disabled={busy}
          label={t('printing.width')}
          onChange={(value) => void save({ width: value === '58' ? 58 : 80 })}
          options={WIDTHS}
          value={`${width}`}
        />
      </FormField>
      <Switch
        disabled={busy}
        helpText={t('printing.autoPrintHelp')}
        label={t('printing.autoPrint')}
        onValueChange={(value) => void save({ autoPrint: value })}
        value={autoPrint}
      />
      <Row gap="sm" wrap>
        <Button
          disabled={blocked}
          icon="printer-outline"
          label={t('printing.testPrint')}
          onPress={() =>
            void test(
              (chosen) => ticketPrinter.print(chosen, testTicket(width)),
              t('printing.testPrintSent'),
            )
          }
          variant="secondary"
        />
        <Button
          disabled={blocked}
          icon="cash-register"
          label={t('printing.testDrawer')}
          onPress={() =>
            void test((chosen) => ticketPrinter.openDrawer(chosen), t('printing.testDrawerSent'))
          }
          variant="secondary"
        />
      </Row>
    </Card>
  );
}

/**
 * La impresora de tickets de este equipo. Solo existe en la app de escritorio: el
 * navegador y Android no llegan a la cola de impresión de Windows.
 */
export function PrinterCard() {
  const desktop = getDesktop();
  return desktop && <PrinterForm desktop={desktop} />;
}
