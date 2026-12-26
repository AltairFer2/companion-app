import { useEffect, useRef, useState } from 'react';

import { useApi } from '@/core/auth';
import { CREDIT_TERM_PAYMENTS, PAYMENT_TYPE_CASH, PAYMENT_TYPE_CREDIT } from '@/core/catalogs';
import { formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import { useSyncStatus } from '@/core/sync';
import { ResourceInlineEdit } from '@/resources';
import {
  Banner,
  Button,
  ChipGroup,
  Divider,
  IconButton,
  Modal,
  NumberField,
  QuickAmounts,
  Row,
  Select,
  Stack,
  Text,
  TextField,
  useToast,
} from '@/ui';

import { CONFIGURE_CREDIT, CUSTOMER_CREDIT_FIELDS, customers } from '../customers';
import { AmountLine } from './AmountLine';
import type { ChargedLine } from './cart';
import { CreditSection, TERMS_PROBLEM_MESSAGE } from './CreditSection';
import type { CreditTerms, TermsDraft } from './creditTerms';
import { checkCreditLimit, localDate, quoteCredit } from './creditTerms';
import type { Payment, PaymentCheck, PaymentMethod, PaymentProblem } from './payments';
import {
  cashSuggestions,
  checkPayments,
  MAX_PAYMENTS,
  REFERENCE_MAX,
  remainderFor,
} from './payments';
import { useCurrentSale } from './SaleProvider';
import {
  readCreditAccount,
  useCreditAccount,
  useNewSaleId,
  useRecordSale,
  useSaleFolio,
  useUnattendedSales,
} from './saleData';
import { buildSaleBody } from './saleRequest';
import { amountCents } from './saleTotals';

const MONEY_DECIMALS = 2;
const MIN_PAYMENT = 0.01;
const NO_AMOUNT = '0.00';

/**
 * Cuánto espera el resultado de una venta a crédito a que el servidor la
 * registre antes de dejar seguir: con conexión llega en segundos; si no llega,
 * la venta sigue en la cola y la persona no se queda detenida.
 */
export const CREDIT_RESULT_WAIT = { timeoutMs: 20_000 };

/** El plazo antes de capturarlo: en pagos, y lo demás lo decide la persona. */
const EMPTY_TERMS: TermsDraft = {
  termTypeId: CREDIT_TERM_PAYMENTS,
  numberOfPayments: null,
  frequencyId: null,
  deadline: '',
};

/** Un pago como se captura: puede estar a medias. */
interface Entry {
  key: number;
  methodId: string | null;
  amount: number | null;
  reference: string;
}

/** Lo que se cobró en una venta que ya quedó guardada en el dispositivo. */
interface Charged {
  saleId: string;
  total: string;
  paid: string;
  change: string;
  /** Lo que se fue a crédito, si la venta lleva un pago a crédito. */
  financed?: string;
}

type Phase =
  { kind: 'editing'; error?: string } | { kind: 'saving' } | { kind: 'done'; charged: Charged };

/** Lo que impide enviar los pagos y se le dice a la persona. Lo que falta ya se ve en «Falta». */
const PROBLEM_MESSAGE: Partial<Record<PaymentProblem, string>> = {
  belowMinimum: t('sales.charge.problemBelowMinimum'),
  tooMany: t('sales.charge.problemTooMany', { max: MAX_PAYMENTS }),
  changeNotFromCash: t('sales.charge.problemChangeNotFromCash'),
  creditRepeated: t('sales.charge.problemCreditRepeated'),
  creditWithChange: t('sales.charge.problemCreditWithChange'),
};

interface BalanceProps {
  check: PaymentCheck | null;
}

/** Cuánto se lleva pagado y cuánto falta o cuánto cambio se entrega. */
function Balance({ check }: BalanceProps) {
  if (!check) {
    return null;
  }
  const covered = check.problem !== 'insufficient' && check.problem !== 'none';
  return (
    <Stack gap="sm">
      <AmountLine amount={check.paid} label={t('sales.charge.paid')} testID="charge-paid" />
      {covered ? (
        <AmountLine
          amount={check.change}
          label={t('sales.charge.change')}
          strong
          testID="charge-change"
        />
      ) : (
        <AmountLine
          amount={check.missing}
          label={t('sales.charge.missing')}
          strong
          testID="charge-missing"
        />
      )}
    </Stack>
  );
}

interface ResultDialogProps {
  charged: Charged;
  onClose: () => void;
}

/** Si ya pasó el tiempo que el resultado de una venta a crédito espera al servidor. */
function useWaitedEnough(waiting: boolean): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const timer = setTimeout(() => setWaited(true), CREDIT_RESULT_WAIT.timeoutMs);
    return () => clearTimeout(timer);
  }, [waiting]);
  return waited;
}

/**
 * La venta ya cobrada. Las cifras son las que se cobraron y se ven de inmediato;
 * el folio lo asigna el servidor y aparece cuando la venta baja con él. Si el
 * servidor la rechaza, lo dice aquí y la venta queda en la lista por atender.
 *
 * Una venta a crédito no se da por cobrada hasta que el servidor la registra:
 * es él quien otorga el crédito, y puede negarlo. Mientras tanto la ventana
 * espera; si la conexión se va o el servidor tarda, lo dice y deja seguir.
 */
function ResultDialog({ charged, onClose }: ResultDialogProps) {
  const folio = useSaleFolio(charged.saleId);
  const rejection = useUnattendedSales().find((kept) => kept.id === charged.saleId);
  const connected = useSyncStatus()?.connected ?? false;
  const unanswered = charged.financed !== undefined && !folio && !rejection;
  const waited = useWaitedEnough(unanswered);
  const late = unanswered && (waited || !connected);
  const waiting = unanswered && !late;
  const title = folio
    ? t('sales.charge.registered')
    : rejection
      ? t('sales.charge.notRegistered')
      : unanswered
        ? t('sales.charge.registering')
        : t('sales.charge.saved');
  return (
    <Modal
      footer={
        <Stack grow>
          <Button label={t('sales.charge.newSale')} loading={waiting} onPress={onClose} size="lg" />
        </Stack>
      }
      onClose={waiting ? undefined : onClose}
      testID="charge-dialog"
      title={title}
      visible
    >
      <Stack gap="md">
        {late ? (
          <Banner message={t('sales.charge.creditLate')} testID="charge-credit-late" tone="info" />
        ) : null}
        {folio ? (
          <Row justify="between">
            <Text tone="muted">{t('sales.charge.folio')}</Text>
            <Text size="lg" testID="charge-folio" weight="bold">
              {folio}
            </Text>
          </Row>
        ) : rejection ? (
          <Banner
            message={t('sales.charge.rejected', { message: rejection.message })}
            testID="charge-rejected"
            tone="danger"
          />
        ) : (
          <Text testID="charge-folio" tone="muted">
            {unanswered ? t('sales.charge.creditWaiting') : t('sales.charge.folioPending')}
          </Text>
        )}
        <AmountLine amount={charged.total} label={t('sales.pos.total')} testID="charge-total" />
        <AmountLine amount={charged.paid} label={t('sales.charge.paid')} testID="charge-paid" />
        {charged.financed === undefined ? null : (
          <AmountLine
            amount={charged.financed}
            label={t('sales.charge.onCredit')}
            testID="charge-on-credit"
          />
        )}
        <Divider />
        <AmountLine
          amount={charged.change}
          label={t('sales.charge.change')}
          strong
          testID="charge-change"
        />
      </Stack>
    </Modal>
  );
}

export interface ChargeDialogProps {
  /** Total de la venta, ya confirmado, como texto decimal. */
  total: string;
  /** Las partidas con el precio y el descuento que se cobran. */
  lines: readonly ChargedLine[];
  customerId: string | null;
  /** Formas de pago con que se puede cobrar; al menos una. */
  methods: readonly PaymentMethod[];
  /**
   * Venta rápida: una venta guardada sin cambio ni crédito cierra la ventana y
   * avisa, sin esperar otro toque.
   */
  quick?: boolean;
  onClose: () => void;
}

/**
 * Cobra la venta en curso: con qué se paga, cuánto se recibe y cuánto cambio se
 * entrega. La venta se guarda en el dispositivo y de ahí sube sola, haya o no
 * conexión: cobrar nunca espera a la API. Lleva un identificador que nace al
 * abrir esta ventana: un doble toque no guarda dos ventas, y lo que la cola
 * reenvíe llega a la API como la misma venta.
 *
 * El pago a crédito es la excepción: lo que el cliente debe solo lo sabe el
 * servidor, así que pide conexión. La cuenta se consulta al elegirlo y otra vez
 * justo antes de guardar; la venta sigue subiendo por la cola, con su plazo.
 *
 * Ya guardada, la ventana muestra lo cobrado. Vendiendo rápido solo se queda si
 * hay algo que atender: un cambio que entregar o un crédito que el servidor
 * todavía no otorga.
 */
export function ChargeDialog({
  total,
  lines,
  customerId,
  methods,
  quick = false,
  onClose,
}: ChargeDialogProps) {
  const { dispatch, setCustomerId } = useCurrentSale();
  const { showToast } = useToast();
  const api = useApi();
  const can = usePermissions();
  const saleId = useNewSaleId();
  const record = useRecordSale();
  const [split, setSplit] = useState(false);
  const nextKey = useRef(1);
  const [entries, setEntries] = useState<Entry[]>([
    // El cobro más común queda listo al abrir: la primera forma de pago por el total.
    { key: 0, methodId: methods[0]?.id ?? null, amount: Number(total), reference: '' },
  ]);
  const [phase, setPhase] = useState<Phase>({ kind: 'editing' });
  const [terms, setTerms] = useState<TermsDraft>(EMPTY_TERMS);
  // Sin elegir (`undefined`) es la del cliente, hasta que quien puede cambiarla escribe otra.
  const [chosenRate, setChosenRate] = useState<number | null>();
  const [configuring, setConfiguring] = useState(false);
  // Un segundo toque llega antes de que el botón se vea deshabilitado.
  const saving = useRef(false);

  const typeOf = (methodId: string | null) =>
    methods.find((method) => method.id === methodId)?.typeId;
  const isCash = (entry: Entry) => typeOf(entry.methodId) === PAYMENT_TYPE_CASH;
  const isCredit = (entry: Entry) => typeOf(entry.methodId) === PAYMENT_TYPE_CREDIT;
  const creditEntry = entries.find(isCredit);
  const canConfigure = can(CONFIGURE_CREDIT);
  const credit = useCreditAccount(customerId, creditEntry !== undefined);
  const account = credit.state.kind === 'ready' ? credit.state.account : null;

  // El pago a crédito no se captura: es lo que falta después de los demás.
  const complete = entries.every(
    (entry) => entry.methodId !== null && (isCredit(entry) || entry.amount !== null),
  );
  const toPayment = (entry: Entry, amount: string): Payment => ({
    methodId: entry.methodId as string,
    typeId: typeOf(entry.methodId) as number,
    amount,
    reference: entry.reference,
  });
  const captured = (entry: Entry) => (entry.amount as number).toFixed(MONEY_DECIMALS);
  const financed = remainderFor(
    total,
    complete
      ? entries.filter((entry) => !isCredit(entry)).map((entry) => ({ amount: captured(entry) }))
      : [],
  );
  // Solo un pago lleva lo que falta: otro a crédito no tendría de dónde.
  const creditAmount = (entry: Entry) => (entry === creditEntry ? financed : NO_AMOUNT);
  const payments: Payment[] = complete
    ? entries.map((entry) =>
        toPayment(entry, isCredit(entry) ? creditAmount(entry) : captured(entry)),
      )
    : [];
  const check = complete ? checkPayments(total, payments) : null;

  const rate =
    canConfigure && chosenRate !== undefined
      ? chosenRate
      : account
        ? Number(account.credit_rate)
        : null;
  const quoted =
    creditEntry && account && complete && financed !== NO_AMOUNT
      ? rate === null
        ? 'rate'
        : quoteCredit({
            financed,
            rate: rate.toFixed(MONEY_DECIMALS),
            sendsRate: canConfigure,
            draft: terms,
            start: localDate(new Date()),
          })
      : null;
  const quote = quoted !== null && typeof quoted !== 'string' ? quoted : null;
  const termsProblem = typeof quoted === 'string' ? quoted : null;
  const limit = account ? checkCreditLimit(account, quote?.total ?? NO_AMOUNT) : null;
  const creditReady = !creditEntry || (quote !== null && limit !== null && !limit.exceeded);

  const change = (key: number, changes: Partial<Entry>) =>
    setEntries((current) =>
      current.map((entry) => (entry.key === key ? { ...entry, ...changes } : entry)),
    );

  /**
   * Lo que el cliente debía al elegir el crédito no sirve para venderle ahora:
   * la cuenta se pide otra vez justo antes de guardar, y con ella se revisa lo
   * mismo que se vio. Entrega el plazo que viaja, o por qué no se cobra.
   */
  const verifyCredit = async (): Promise<CreditTerms | string> => {
    if (customerId === null || quote === null || rate === null) {
      return t('sales.credit.changed');
    }
    let fresh;
    try {
      fresh = await readCreditAccount(api, customerId);
    } catch {
      return t('sales.credit.unverified');
    }
    if (fresh === null) {
      return t('sales.credit.notEnabled');
    }
    const again = quoteCredit({
      financed,
      // Quien no la cambia cobra con la que el cliente tenga en este momento.
      rate: canConfigure ? rate.toFixed(MONEY_DECIMALS) : fresh.credit_rate,
      sendsRate: canConfigure,
      draft: terms,
      start: localDate(new Date()),
    });
    if (typeof again === 'string') {
      return TERMS_PROBLEM_MESSAGE[again];
    }
    if (again.total !== quote.total) {
      return t('sales.credit.changed');
    }
    const fits = checkCreditLimit(fresh, again.total);
    return fits.exceeded
      ? t('sales.credit.overLimit', {
          total: formatMoney(again.total),
          available: formatMoney(fits.available ?? NO_AMOUNT),
        })
      : again.terms;
  };

  const ready =
    saleId !== undefined &&
    record !== null &&
    lines.length > 0 &&
    check?.problem === null &&
    creditReady;
  const confirm = async () => {
    if (!ready || saving.current) {
      return;
    }
    saving.current = true;
    setPhase({ kind: 'saving' });
    let creditTerms: CreditTerms | undefined;
    if (creditEntry) {
      const verified = await verifyCredit();
      if (typeof verified === 'string') {
        saving.current = false;
        setPhase({ kind: 'editing', error: verified });
        // Lo que se ve queda al día con lo que el servidor acaba de contestar.
        void credit.refresh();
        return;
      }
      creditTerms = verified;
    }
    try {
      await record(
        saleId,
        buildSaleBody({ lines, customerId, payments, total, occurredAt: new Date(), creditTerms }),
      );
    } catch {
      saving.current = false;
      setPhase({ kind: 'editing', error: t('sales.charge.saveFailed') });
      return;
    }
    // Ya guardada no se vuelve a cobrar: `saving` se queda puesto con la ventana.
    dispatch({ type: 'clear' });
    setCustomerId(null);
    if (quick && !creditEntry && amountCents(check.change) === 0n) {
      // Sin cambio que entregar ni crédito que esperar, el resultado no dice nada
      // que pida otro toque: un aviso basta y ya se puede vender otra vez.
      showToast({
        message: t('sales.charge.savedNotice', { total: formatMoney(total) }),
        tone: 'success',
        // Arriba: abajo taparía «Cobrar», que es lo que se toca en la venta siguiente.
        placement: 'top',
      });
      onClose();
      return;
    }
    setPhase({
      kind: 'done',
      charged: {
        saleId,
        total,
        paid: check.paid,
        change: check.change,
        financed: creditEntry ? financed : undefined,
      },
    });
  };

  if (phase.kind === 'done') {
    return <ResultDialog charged={phase.charged} onClose={onClose} />;
  }

  if (configuring && customerId !== null) {
    // En la misma ventana: lo capturado del cobro sigue aquí al regresar.
    return (
      <Modal
        onClose={() => setConfiguring(false)}
        testID="charge-dialog"
        title={t('sales.credit.configureTitle')}
        visible
      >
        <ResourceInlineEdit
          config={customers}
          fields={CUSTOMER_CREDIT_FIELDS}
          id={customerId}
          onCancel={() => setConfiguring(false)}
          onSaved={() => {
            setConfiguring(false);
            // La tasa que se ve vuelve a ser la del cliente, que pudo cambiar.
            setChosenRate(undefined);
            void credit.refresh();
          }}
        />
      </Modal>
    );
  }

  const [first] = entries;
  const methodOptions = methods.map((method) => ({ value: method.id, label: method.name }));
  // Una venta lleva un solo pago a crédito: a los demás pagos no se les ofrece.
  const optionsFor = (entry: Entry) =>
    methodOptions.filter(
      (option) =>
        typeOf(option.value) !== PAYMENT_TYPE_CREDIT || !creditEntry || entry === creditEntry,
    );
  const nothingToFinance =
    creditEntry !== undefined && check?.problem === 'belowMinimum' && financed === NO_AMOUNT;
  const problem = nothingToFinance
    ? t('sales.credit.nothingLeft')
    : check?.problem
      ? PROBLEM_MESSAGE[check.problem]
      : undefined;
  const pick = (methodId: string) =>
    setEntries([{ key: 0, methodId, amount: Number(total), reference: '' }]);
  const quickAmounts = [
    { value: Number(total), label: t('sales.charge.exact') },
    ...cashSuggestions(total).map((amount) => ({
      value: Number(amount),
      label: formatMoney(amount),
    })),
  ];

  return (
    <Modal
      footer={
        <Stack gap="sm" grow>
          <Balance check={check} />
          <Button
            disabled={!ready}
            label={t('sales.charge.confirm', { total: formatMoney(total) })}
            loading={phase.kind === 'saving'}
            onPress={() => void confirm()}
            size="lg"
            testID="charge-confirm"
          />
        </Stack>
      }
      onClose={phase.kind === 'saving' ? undefined : onClose}
      testID="charge-dialog"
      title={t('sales.charge.title')}
      visible
    >
      <Stack gap="md">
        <AmountLine amount={total} label={t('sales.pos.total')} strong testID="charge-total" />
        {phase.kind === 'editing' && phase.error ? (
          <Banner message={phase.error} testID="charge-error" tone="danger" />
        ) : null}
        {problem ? <Banner message={problem} tone="warning" /> : null}
        {!complete ? <Banner message={t('sales.charge.problemIncomplete')} tone="info" /> : null}
        {split || !first ? (
          <>
            {entries.map((entry, index) => (
              <Stack gap="sm" key={entry.key} testID={`charge-payment-${index + 1}`}>
                <Row justify="between">
                  <Text weight="semibold">{t('sales.charge.payment', { number: index + 1 })}</Text>
                  {entries.length > 1 ? (
                    <IconButton
                      accessibilityLabel={t('sales.charge.removePayment', { number: index + 1 })}
                      icon="close"
                      onPress={() =>
                        setEntries((current) => current.filter((kept) => kept.key !== entry.key))
                      }
                      size="sm"
                      variant="ghost"
                    />
                  ) : null}
                </Row>
                <Select
                  label={t('sales.charge.method')}
                  onChange={(methodId) => change(entry.key, { methodId })}
                  options={optionsFor(entry)}
                  required
                  value={entry.methodId}
                />
                {isCredit(entry) ? (
                  <Stack gap="xs">
                    <AmountLine
                      amount={creditAmount(entry)}
                      label={t('sales.credit.amount')}
                      testID="charge-credit-amount"
                    />
                    <Text size="sm" tone="muted">
                      {t('sales.credit.amountHelp')}
                    </Text>
                  </Stack>
                ) : (
                  <NumberField
                    decimals={MONEY_DECIMALS}
                    label={isCash(entry) ? t('sales.charge.received') : t('sales.charge.amount')}
                    min={MIN_PAYMENT}
                    onChangeValue={(amount) => change(entry.key, { amount })}
                    padDecimals
                    prefix="$"
                    required
                    value={entry.amount}
                  />
                )}
                {isCash(entry) || isCredit(entry) || entry.methodId === null ? null : (
                  <TextField
                    helpText={t('sales.charge.referenceHelp')}
                    label={t('sales.charge.reference')}
                    maxLength={REFERENCE_MAX}
                    onChangeText={(reference) => change(entry.key, { reference })}
                    value={entry.reference}
                  />
                )}
                <Divider />
              </Stack>
            ))}
            <Row gap="sm" wrap>
              <Button
                disabled={entries.length >= MAX_PAYMENTS}
                icon="plus"
                label={t('sales.charge.add')}
                onPress={() => {
                  const key = nextKey.current;
                  nextKey.current += 1;
                  // El pago nuevo propone lo que falta por cubrir.
                  const missing = check ? Number(check.missing) : 0;
                  setEntries((current) => [
                    ...current,
                    { key, methodId: null, amount: missing > 0 ? missing : null, reference: '' },
                  ]);
                }}
                variant="secondary"
              />
              <Button
                label={t('sales.charge.single')}
                onPress={() => {
                  setSplit(false);
                  pick(first?.methodId ?? methods[0]?.id ?? '');
                }}
                variant="ghost"
              />
            </Row>
          </>
        ) : (
          <>
            <ChipGroup
              label={t('sales.charge.methods')}
              onToggle={pick}
              options={methodOptions}
              selected={first.methodId ? [first.methodId] : []}
              testID="charge-methods"
            />
            {isCash(first) ? (
              <>
                <NumberField
                  decimals={MONEY_DECIMALS}
                  label={t('sales.charge.received')}
                  min={MIN_PAYMENT}
                  onChangeValue={(amount) => change(first.key, { amount })}
                  padDecimals
                  prefix="$"
                  required
                  value={first.amount}
                />
                <QuickAmounts
                  amounts={quickAmounts}
                  label={t('sales.charge.quick')}
                  onPick={(amount) => change(first.key, { amount })}
                  testID="charge-quick"
                />
              </>
            ) : isCredit(first) ? null : (
              <TextField
                helpText={t('sales.charge.referenceHelp')}
                label={t('sales.charge.reference')}
                maxLength={REFERENCE_MAX}
                onChangeText={(reference) => change(first.key, { reference })}
                value={first.reference}
              />
            )}
            <Row>
              <Button
                icon="call-split"
                label={t('sales.charge.split')}
                onPress={() => setSplit(true)}
                variant="ghost"
              />
            </Row>
          </>
        )}
        {creditEntry ? (
          <CreditSection
            account={credit.state}
            canConfigure={canConfigure}
            disabled={phase.kind === 'saving'}
            hasCustomer={customerId !== null}
            limit={limit}
            onConfigure={() => setConfiguring(true)}
            onRateChange={setChosenRate}
            onRetry={() => void credit.refresh()}
            onTermsChange={setTerms}
            problem={termsProblem}
            quote={quote}
            rate={rate}
            terms={terms}
          />
        ) : null}
      </Stack>
    </Modal>
  );
}
