import { catalogOptions, CREDIT_TERM_DEADLINE, useCatalogs } from '@/core/catalogs';
import { formatDate, formatMoney, formatRate } from '@/core/format';
import { t } from '@/core/i18n';
import {
  Banner,
  Button,
  Divider,
  LoadingState,
  NumberField,
  Row,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextField,
} from '@/ui';

import { AmountLine } from './AmountLine';
import type { CreditQuote, LimitCheck, TermsDraft, TermsProblem } from './creditTerms';
import { MAX_CREDIT_PAYMENTS, MAX_CREDIT_RATE, MIN_CREDIT_RATE } from './creditTerms';
import type { CreditAccountState } from './saleData';

const RATE_DECIMALS = 2;
const DATE_LENGTH = 10;

/** Lo que falta o no vale del plazo capturado, dicho a la persona. */
export const TERMS_PROBLEM_MESSAGE: Record<TermsProblem, string> = {
  payments: t('sales.credit.problemPayments', { max: MAX_CREDIT_PAYMENTS }),
  frequency: t('sales.credit.problemFrequency'),
  deadline: t('sales.credit.problemDeadline'),
  deadlinePast: t('sales.credit.problemDeadlinePast'),
  paymentTooSmall: t('sales.credit.problemPaymentTooSmall'),
  rate: t('sales.credit.problemRate', { min: MIN_CREDIT_RATE, max: MAX_CREDIT_RATE }),
};

/** «4 pagos de $275.00: el primero el 09/01/2027 y el último el 23/02/2027.» */
function scheduleText({ schedule }: CreditQuote): string {
  const first = schedule[0];
  const last = schedule.at(-1);
  if (!first || !last) {
    return '';
  }
  if (schedule.length === 1) {
    return t('sales.credit.scheduleOne', {
      amount: formatMoney(first.amount),
      date: formatDate(first.dueDate),
    });
  }
  const dates = { first: formatDate(first.dueDate), last: formatDate(last.dueDate) };
  return first.amount === last.amount
    ? t('sales.credit.scheduleEqual', {
        count: schedule.length,
        amount: formatMoney(first.amount),
        ...dates,
      })
    : t('sales.credit.scheduleLast', {
        count: schedule.length,
        others: schedule.length - 1,
        amount: formatMoney(first.amount),
        lastAmount: formatMoney(last.amount),
        ...dates,
      });
}

interface TextLineProps {
  label: string;
  value: string;
  testID: string;
}

function TextLine({ label, value, testID }: TextLineProps) {
  return (
    <Row justify="between">
      <Text tone="muted" weight="semibold">
        {label}
      </Text>
      <Text tabular testID={testID} weight="medium">
        {value}
      </Text>
    </Row>
  );
}

export interface CreditSectionProps {
  hasCustomer: boolean;
  /** Lo que se sabe de la cuenta de crédito del cliente. */
  account: CreditAccountState;
  terms: TermsDraft;
  onTermsChange: (terms: TermsDraft) => void;
  /** La tasa que se aplica, en porcentaje; `null` si quien puede cambiarla la dejó vacía. */
  rate: number | null;
  onRateChange: (rate: number | null) => void;
  /** Si la persona puede configurar el crédito del cliente: cambia la tasa y ajusta su cuenta. */
  canConfigure: boolean;
  /** El crédito ya calculado, o `null` mientras falte algo. */
  quote: CreditQuote | null;
  problem: TermsProblem | null;
  limit: LimitCheck | null;
  disabled: boolean;
  onConfigure: () => void;
  onRetry: () => void;
}

/**
 * Lo que la venta lleva a crédito: cuánto puede deber el cliente, en qué plazo
 * paga y, antes de cobrar, lo que va a deber con su interés y su calendario.
 * Todo lo que impide cobrar a crédito se dice aquí, con su motivo.
 */
export function CreditSection({
  hasCustomer,
  account,
  terms,
  onTermsChange,
  rate,
  onRateChange,
  canConfigure,
  quote,
  problem,
  limit,
  disabled,
  onConfigure,
  onRetry,
}: CreditSectionProps) {
  const catalogs = useCatalogs().data;
  const termTypes = catalogOptions(catalogs, 'credit_term_types').map((option) => ({
    value: String(option.value),
    label: option.label,
  }));
  const frequencies = catalogOptions(catalogs, 'payment_frequencies');

  let content;
  if (!hasCustomer) {
    content = (
      <Banner message={t('sales.credit.needsCustomer')} testID="credit-blocked" tone="warning" />
    );
  } else if (account.kind === 'offline') {
    content = <Banner message={t('sales.credit.offline')} testID="credit-blocked" tone="warning" />;
  } else if (account.kind === 'failed') {
    content = (
      <Banner
        actionLabel={t('common.retry')}
        message={t('sales.credit.failed')}
        onAction={onRetry}
        testID="credit-blocked"
        tone="danger"
      />
    );
  } else if (account.kind === 'notEnabled') {
    content = (
      <Banner
        actionLabel={canConfigure ? t('sales.credit.configure') : undefined}
        message={
          canConfigure
            ? t('sales.credit.notEnabled')
            : `${t('sales.credit.notEnabled')} ${t('sales.credit.askManager')}`
        }
        onAction={canConfigure ? onConfigure : undefined}
        testID="credit-blocked"
        tone="warning"
      />
    );
  } else if (account.kind !== 'ready' || termTypes.length === 0) {
    content = <LoadingState label={t('sales.credit.loading')} testID="credit-loading" />;
  } else {
    const { credit_limit: creditLimit, balance, credit_rate: customerRate } = account.account;
    const available = limit?.available ?? account.account.available;
    const noLimit = t('finance.accounts.noLimit');
    content = (
      <>
        <TextLine
          label={t('finance.accounts.limit')}
          testID="credit-limit"
          value={Number(creditLimit) > 0 ? formatMoney(creditLimit) : noLimit}
        />
        <TextLine
          label={t('finance.accounts.balance')}
          testID="credit-balance"
          value={formatMoney(balance)}
        />
        <TextLine
          label={t('finance.accounts.available')}
          testID="credit-available"
          value={available === null ? noLimit : formatMoney(available)}
        />
        {canConfigure ? (
          <Row>
            <Button
              disabled={disabled}
              icon="tune"
              label={t('sales.credit.adjust')}
              onPress={onConfigure}
              size="sm"
              variant="ghost"
            />
          </Row>
        ) : null}
        <SegmentedControl
          disabled={disabled}
          fullWidth
          label={t('finance.credits.termType')}
          onChange={(termTypeId) => onTermsChange({ ...terms, termTypeId: Number(termTypeId) })}
          options={termTypes}
          testID="credit-term-type"
          value={String(terms.termTypeId)}
        />
        {terms.termTypeId === CREDIT_TERM_DEADLINE ? (
          <TextField
            disabled={disabled}
            label={t('finance.credits.deadline')}
            maxLength={DATE_LENGTH}
            onChangeText={(deadline) => onTermsChange({ ...terms, deadline })}
            placeholder={t('form.datePlaceholder')}
            required
            value={terms.deadline}
          />
        ) : (
          <>
            <NumberField
              disabled={disabled}
              label={t('finance.credits.numberOfPayments')}
              max={MAX_CREDIT_PAYMENTS}
              min={1}
              onChangeValue={(numberOfPayments) => onTermsChange({ ...terms, numberOfPayments })}
              required
              value={terms.numberOfPayments}
            />
            <Select
              disabled={disabled}
              label={t('finance.credits.frequency')}
              onChange={(frequencyId) => onTermsChange({ ...terms, frequencyId })}
              options={frequencies}
              required
              value={terms.frequencyId}
            />
          </>
        )}
        {canConfigure ? (
          <NumberField
            decimals={RATE_DECIMALS}
            disabled={disabled}
            helpText={t('sales.credit.rateHelp')}
            label={t('finance.credits.rate')}
            max={MAX_CREDIT_RATE}
            min={0}
            onChangeValue={onRateChange}
            required
            suffix="%"
            value={rate}
          />
        ) : (
          <Stack gap="xs">
            <TextLine
              label={t('finance.credits.rate')}
              testID="credit-rate"
              value={formatRate(customerRate)}
            />
            <Text size="sm" tone="muted">
              {t('sales.credit.rateFixed')}
            </Text>
          </Stack>
        )}
        {problem ? (
          <Banner message={TERMS_PROBLEM_MESSAGE[problem]} testID="credit-problem" tone="info" />
        ) : null}
        {quote ? (
          <Stack gap="sm" testID="credit-preview">
            <Divider />
            <AmountLine
              amount={quote.financed}
              label={t('sales.credit.financed')}
              testID="credit-financed"
            />
            <AmountLine
              amount={quote.interest}
              label={t('sales.credit.interest', { rate: formatRate(quote.rate) })}
              testID="credit-interest"
            />
            <AmountLine
              amount={quote.total}
              label={t('sales.credit.total')}
              strong
              testID="credit-total"
            />
            <Text testID="credit-schedule">{scheduleText(quote)}</Text>
          </Stack>
        ) : null}
        {quote && limit?.exceeded ? (
          <Banner
            message={t('sales.credit.overLimit', {
              total: formatMoney(quote.total),
              available: formatMoney(limit.available ?? '0'),
            })}
            testID="credit-over-limit"
            tone="danger"
          />
        ) : null}
      </>
    );
  }

  return (
    <Stack gap="sm" testID="charge-credit">
      <Divider />
      <Text weight="semibold">{t('sales.credit.title')}</Text>
      {content}
    </Stack>
  );
}
