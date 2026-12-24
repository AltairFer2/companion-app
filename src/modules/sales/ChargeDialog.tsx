import { useRef, useState } from 'react';

import type { Schemas } from '@/core/api';
import { ApiError, errorMessage, NetworkError } from '@/core/api';
import { useApi, useSessionStore } from '@/core/auth';
import { formatMoney } from '@/core/format';
import { t } from '@/core/i18n';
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
} from '@/ui';

import type { CartLine } from './cart';
import type { Payment, PaymentCheck, PaymentMethod, PaymentProblem } from './payments';
import {
  cashSuggestions,
  checkPayments,
  MAX_PAYMENTS,
  PAYMENT_TYPE_CASH,
  REFERENCE_MAX,
} from './payments';
import type { PendingCharge } from './SaleProvider';
import { useCurrentSale } from './SaleProvider';
import { useNewSaleId } from './saleData';
import { buildSaleRequest } from './saleRequest';
import { amountCents } from './saleTotals';

type Sale = Schemas['Sale'];

const MONEY_DECIMALS = 2;
const MIN_PAYMENT = 0.01;
const SERVER_ERROR = 500;
const SALES_PATH = '/sales/';

/** Un pago como se captura: puede estar a medias. */
interface Entry {
  key: number;
  methodId: string | null;
  amount: number | null;
  reference: string;
}

type Phase =
  | { kind: 'editing'; error?: string }
  | { kind: 'sending' }
  /** El cobro salió y no llegó respuesta: solo se puede reenviar igual. */
  | { kind: 'unconfirmed'; retrying: boolean }
  | { kind: 'done'; sale: Sale; expectedTotal: string };

/** Lo que impide enviar los pagos y se le dice a la persona. Lo que falta ya se ve en «Falta». */
const PROBLEM_MESSAGE: Partial<Record<PaymentProblem, string>> = {
  belowMinimum: t('sales.charge.problemBelowMinimum'),
  tooMany: t('sales.charge.problemTooMany', { max: MAX_PAYMENTS }),
  changeNotFromCash: t('sales.charge.problemChangeNotFromCash'),
};

interface AmountLineProps {
  label: string;
  amount: string;
  testID: string;
  strong?: boolean;
}

function AmountLine({ label, amount, testID, strong = false }: AmountLineProps) {
  return (
    <Row justify="between">
      <Text size={strong ? 'lg' : 'md'} tone={strong ? 'default' : 'muted'} weight="semibold">
        {label}
      </Text>
      <Text size={strong ? 'xl' : 'md'} tabular testID={testID} weight={strong ? 'bold' : 'medium'}>
        {formatMoney(amount)}
      </Text>
    </Row>
  );
}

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

interface ResultProps {
  sale: Sale;
  expectedTotal: string;
}

/** La venta como quedó registrada: las cifras son las de la API, no las del carrito. */
function Result({ sale, expectedTotal }: ResultProps) {
  const differs = amountCents(sale.total) !== amountCents(expectedTotal);
  return (
    <Stack gap="md">
      {differs ? (
        <Banner
          message={t('sales.charge.differentTotal', {
            registered: formatMoney(sale.total),
            shown: formatMoney(expectedTotal),
          })}
          tone="warning"
        />
      ) : null}
      <Row justify="between">
        <Text tone="muted">{t('sales.charge.folio')}</Text>
        <Text size="lg" testID="charge-folio" weight="bold">
          {sale.folio}
        </Text>
      </Row>
      <AmountLine amount={sale.total} label={t('sales.pos.total')} testID="charge-total" />
      <AmountLine amount={sale.paid_total} label={t('sales.charge.paid')} testID="charge-paid" />
      <Divider />
      <AmountLine
        amount={sale.change}
        label={t('sales.charge.change')}
        strong
        testID="charge-change"
      />
    </Stack>
  );
}

export interface ChargeDialogProps {
  /** Total de la venta, ya confirmado, como texto decimal. */
  total: string;
  lines: readonly CartLine[];
  customerId: string | null;
  /** Formas de pago con que se puede cobrar; al menos una. */
  methods: readonly PaymentMethod[];
  onClose: () => void;
}

/**
 * Cobra la venta en curso: con qué se paga, cuánto se recibe y cuánto cambio se
 * entrega; la registra en la API y muestra el folio que le tocó. La venta lleva
 * un identificador que nace aquí y viaja también como llave de idempotencia:
 * un doble toque o un reintento nunca registran dos ventas.
 */
export function ChargeDialog({ total, lines, customerId, methods, onClose }: ChargeDialogProps) {
  const api = useApi();
  const store = useSessionStore();
  const { dispatch, setCustomerId, pendingCharge, setPendingCharge } = useCurrentSale();
  const saleId = useNewSaleId();
  const [split, setSplit] = useState(false);
  const nextKey = useRef(1);
  const [entries, setEntries] = useState<Entry[]>([
    // El cobro más común queda listo al abrir: la primera forma de pago por el total.
    { key: 0, methodId: methods[0]?.id ?? null, amount: Number(total), reference: '' },
  ]);
  const [phase, setPhase] = useState<Phase>(
    pendingCharge ? { kind: 'unconfirmed', retrying: false } : { kind: 'editing' },
  );
  // Un segundo toque llega antes de que el botón se vea deshabilitado.
  const sending = useRef(false);

  const typeOf = (methodId: string | null) =>
    methods.find((method) => method.id === methodId)?.typeId;
  const isCash = (entry: Entry) => typeOf(entry.methodId) === PAYMENT_TYPE_CASH;

  const complete = entries.every((entry) => entry.methodId !== null && entry.amount !== null);
  const payments: Payment[] = complete
    ? entries.map((entry) => ({
        methodId: entry.methodId as string,
        typeId: typeOf(entry.methodId) as number,
        amount: (entry.amount as number).toFixed(MONEY_DECIMALS),
        reference: entry.reference,
      }))
    : [];
  const check = complete ? checkPayments(total, payments) : null;

  const change = (key: number, changes: Partial<Entry>) =>
    setEntries((current) =>
      current.map((entry) => (entry.key === key ? { ...entry, ...changes } : entry)),
    );

  const send = async (charge: PendingCharge, retry: boolean) => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    setPhase(retry ? { kind: 'unconfirmed', retrying: true } : { kind: 'sending' });
    setPendingCharge(charge);
    const state = store.getState();
    const owner = state.status === 'signedIn' ? state.summary.session_id : null;
    try {
      const sale = await api.post<Sale>(SALES_PATH, charge.request, {
        idempotencyKey: charge.request.id,
        // Si la sesión cambió mientras se renovaba el token, la venta no se repite en otra.
        retryIf: () => {
          const current = store.getState();
          return current.status === 'signedIn' && current.summary.session_id === owner;
        },
      });
      setPendingCharge(null);
      dispatch({ type: 'clear' });
      setCustomerId(null);
      setPhase({ kind: 'done', sale, expectedTotal: charge.expectedTotal });
    } catch (error) {
      // Sin respuesta, o con un error del servidor, no se sabe si la venta quedó.
      const unknown =
        error instanceof NetworkError ||
        (error instanceof ApiError && error.status >= SERVER_ERROR);
      if (unknown) {
        setPhase({ kind: 'unconfirmed', retrying: false });
      } else {
        setPendingCharge(null);
        setPhase({ kind: 'editing', error: errorMessage(error) });
      }
    } finally {
      sending.current = false;
    }
  };

  const ready = saleId !== undefined && check?.problem === null;
  const confirm = () => {
    if (ready) {
      void send(
        {
          request: buildSaleRequest({ id: saleId, lines, customerId, payments }),
          expectedTotal: total,
        },
        false,
      );
    }
  };

  if (phase.kind === 'done') {
    return (
      <Modal
        footer={
          <Stack grow>
            <Button label={t('sales.charge.newSale')} onPress={onClose} size="lg" />
          </Stack>
        }
        onClose={onClose}
        testID="charge-dialog"
        title={t('sales.charge.registered')}
        visible
      >
        <Result expectedTotal={phase.expectedTotal} sale={phase.sale} />
      </Modal>
    );
  }

  if (pendingCharge && phase.kind === 'unconfirmed') {
    return (
      <Modal
        footer={
          <Stack grow>
            <Button
              label={t('sales.charge.retry')}
              loading={phase.retrying}
              onPress={() => void send(pendingCharge, true)}
              size="lg"
              testID="charge-retry"
            />
          </Stack>
        }
        onClose={phase.retrying ? undefined : onClose}
        testID="charge-dialog"
        title={t('sales.charge.title')}
        visible
      >
        <Stack gap="md">
          <AmountLine
            amount={pendingCharge.expectedTotal}
            label={t('sales.pos.total')}
            strong
            testID="charge-total"
          />
          <Banner message={t('sales.charge.unconfirmed')} tone="warning" />
        </Stack>
      </Modal>
    );
  }

  const [first] = entries;
  const methodOptions = methods.map((method) => ({ value: method.id, label: method.name }));
  const problem = check?.problem ? PROBLEM_MESSAGE[check.problem] : undefined;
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
            loading={phase.kind === 'sending'}
            onPress={confirm}
            size="lg"
            testID="charge-confirm"
          />
        </Stack>
      }
      onClose={phase.kind === 'sending' ? undefined : onClose}
      testID="charge-dialog"
      title={t('sales.charge.title')}
      visible
    >
      <Stack gap="md">
        <AmountLine amount={total} label={t('sales.pos.total')} strong testID="charge-total" />
        {phase.kind === 'editing' && phase.error ? (
          <Banner message={phase.error} tone="danger" />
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
                  options={methodOptions}
                  required
                  value={entry.methodId}
                />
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
                {isCash(entry) || entry.methodId === null ? null : (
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
            ) : (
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
      </Stack>
    </Modal>
  );
}
