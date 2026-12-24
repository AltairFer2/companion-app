import { useRef, useState } from 'react';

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

import type { ChargedLine } from './cart';
import type { Payment, PaymentCheck, PaymentMethod, PaymentProblem } from './payments';
import {
  cashSuggestions,
  checkPayments,
  MAX_PAYMENTS,
  PAYMENT_TYPE_CASH,
  REFERENCE_MAX,
} from './payments';
import { useCurrentSale } from './SaleProvider';
import { useNewSaleId, useRecordSale, useSaleFolio, useUnattendedSales } from './saleData';
import { buildSaleBody } from './saleRequest';

const MONEY_DECIMALS = 2;
const MIN_PAYMENT = 0.01;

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
}

type Phase =
  { kind: 'editing'; error?: string } | { kind: 'saving' } | { kind: 'done'; charged: Charged };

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

interface ResultDialogProps {
  charged: Charged;
  onClose: () => void;
}

/**
 * La venta ya cobrada. Las cifras son las que se cobraron y se ven de inmediato;
 * el folio lo asigna el servidor y aparece cuando la venta baja con él. Si el
 * servidor la rechaza, lo dice aquí y la venta queda en la lista por atender.
 */
function ResultDialog({ charged, onClose }: ResultDialogProps) {
  const folio = useSaleFolio(charged.saleId);
  const rejection = useUnattendedSales().find((kept) => kept.id === charged.saleId);
  const title = folio
    ? t('sales.charge.registered')
    : rejection
      ? t('sales.charge.notRegistered')
      : t('sales.charge.saved');
  return (
    <Modal
      footer={
        <Stack grow>
          <Button label={t('sales.charge.newSale')} onPress={onClose} size="lg" />
        </Stack>
      }
      onClose={onClose}
      testID="charge-dialog"
      title={title}
      visible
    >
      <Stack gap="md">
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
            {t('sales.charge.folioPending')}
          </Text>
        )}
        <AmountLine amount={charged.total} label={t('sales.pos.total')} testID="charge-total" />
        <AmountLine amount={charged.paid} label={t('sales.charge.paid')} testID="charge-paid" />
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
  onClose: () => void;
}

/**
 * Cobra la venta en curso: con qué se paga, cuánto se recibe y cuánto cambio se
 * entrega. La venta se guarda en el dispositivo y de ahí sube sola, haya o no
 * conexión: cobrar nunca espera a la API. Lleva un identificador que nace al
 * abrir esta ventana: un doble toque no guarda dos ventas, y lo que la cola
 * reenvíe llega a la API como la misma venta.
 */
export function ChargeDialog({ total, lines, customerId, methods, onClose }: ChargeDialogProps) {
  const { dispatch, setCustomerId } = useCurrentSale();
  const saleId = useNewSaleId();
  const record = useRecordSale();
  const [split, setSplit] = useState(false);
  const nextKey = useRef(1);
  const [entries, setEntries] = useState<Entry[]>([
    // El cobro más común queda listo al abrir: la primera forma de pago por el total.
    { key: 0, methodId: methods[0]?.id ?? null, amount: Number(total), reference: '' },
  ]);
  const [phase, setPhase] = useState<Phase>({ kind: 'editing' });
  // Un segundo toque llega antes de que el botón se vea deshabilitado.
  const saving = useRef(false);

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

  const ready =
    saleId !== undefined && record !== null && lines.length > 0 && check?.problem === null;
  const confirm = async () => {
    if (!ready || saving.current) {
      return;
    }
    saving.current = true;
    setPhase({ kind: 'saving' });
    try {
      await record(
        saleId,
        buildSaleBody({ lines, customerId, payments, total, occurredAt: new Date() }),
      );
    } catch {
      saving.current = false;
      setPhase({ kind: 'editing', error: t('sales.charge.saveFailed') });
      return;
    }
    // Ya guardada no se vuelve a cobrar: `saving` se queda puesto con la ventana.
    dispatch({ type: 'clear' });
    setCustomerId(null);
    setPhase({
      kind: 'done',
      charged: { saleId, total, paid: check.paid, change: check.change },
    });
  };

  if (phase.kind === 'done') {
    return <ResultDialog charged={phase.charged} onClose={onClose} />;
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
