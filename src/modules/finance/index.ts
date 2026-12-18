import type { Schemas } from '@/core/api';
import { catalogRow } from '@/core/catalogs';
import { formatDate, formatMoney, formatRate } from '@/core/format';
import { t } from '@/core/i18n';
import type { ColumnConfig, ModuleConfig } from '@/resources';
import { defineRelated, defineResource, defineSection } from '@/resources';

type Credit = Schemas['Credit'];
type CreditAccount = Schemas['CreditAccount'];
type CreditPayment = Schemas['CreditPayment'];
type ScheduledPayment = Schemas['ScheduledPayment'];

/** Estados del catálogo `credit_states`. */
const STATE_CURRENT = 1;
const STATE_PAID = 2;
/** Tipos del catálogo `credit_term_types`: en pagos o con fecha límite. */
const TERM_PAYMENTS = 1;
const TERM_DEADLINE = 2;
/** La forma de pago «Crédito» no sirve para abonar a un crédito. */
const PAYMENT_TYPE_CREDIT = 5;
const PAYMENT_TYPE_CASH = 1;
/** Límites que ya valida la API; repetirlos aquí avisa antes de enviar. */
const CONCEPT_MAX = 200;
const REFERENCE_MAX = 60;
const REASON_MAX = 200;
const MAX_PAYMENTS = 60;
const MAX_RATE = 30;

const VIEW_PERMISSION = 'finanzas.credito.ver';
const CREATE_PERMISSION = 'finanzas.credito.crear';
const PAY_PERMISSION = 'finanzas.credito.abonar';
/** Pantalla de créditos en la app: el detalle de uno y el alta. */
const CREDITS_PATH = '/finance/credits';
const CANCEL_PERMISSION = 'finanzas.credito.cancelar';

function stateTone(credit: Credit) {
  if (credit.state_id === STATE_CURRENT) {
    return credit.balance > 0 ? 'warning' : 'success';
  }
  return credit.state_id === STATE_PAID ? 'success' : 'neutral';
}

const stateColumn: ColumnConfig<Credit> = {
  key: 'state',
  title: t('finance.credits.state'),
  value: (credit, { catalogs }) =>
    catalogRow(catalogs, 'credit_states', credit.state_id)?.name ?? '',
  tone: stateTone,
};

const balanceColumn: ColumnConfig<Credit> = {
  key: 'balance',
  title: t('finance.credits.balance'),
  value: (credit) => formatMoney(credit.balance),
  align: 'right',
};

/** «4 pagos, quincenal» o «Hasta el 31/12/2026». */
function termText(credit: Credit, frequency: string | undefined): string {
  if (credit.term_type_id === TERM_DEADLINE) {
    return t('finance.credits.termDeadline', { date: formatDate(credit.deadline) });
  }
  return t('finance.credits.termPayments', {
    count: credit.number_of_payments ?? 0,
    frequency: (frequency ?? '').toLowerCase(),
  });
}

const schedule = defineSection<Credit, ScheduledPayment>({
  key: 'schedule',
  title: t('finance.credits.schedule'),
  items: (credit) => credit.schedule,
  itemKey: (payment) => String(payment.number),
  emptyText: t('finance.credits.scheduleEmpty'),
  columns: [
    { key: 'number', title: t('finance.credits.paymentNumber'), value: (row) => `#${row.number}` },
    { key: 'due', title: t('finance.credits.dueDate'), value: (row) => formatDate(row.due_date) },
    {
      key: 'amount',
      title: t('finance.credits.amount'),
      value: (row) => formatMoney(row.amount),
      align: 'right',
    },
  ],
});

const payments = defineSection<Credit, CreditPayment>({
  key: 'payments',
  title: t('finance.credits.payments'),
  items: (credit) => credit.payments,
  itemKey: (payment) => payment.id,
  emptyText: t('finance.credits.paymentsEmpty'),
  columns: [
    {
      key: 'number',
      title: t('finance.credits.paymentNumber'),
      value: (row) => `#${row.sequence}`,
    },
    { key: 'date', title: t('finance.credits.date'), value: (row) => formatDate(row.occurred_at) },
    {
      key: 'type',
      title: t('finance.credits.paymentType'),
      value: (row, { catalogs }) =>
        catalogRow(catalogs, 'payment_types', row.payment_type_id)?.name ?? '',
      hideOnCompact: true,
    },
    {
      key: 'amount',
      title: t('finance.credits.payment'),
      value: (row) => formatMoney(row.amount),
      align: 'right',
    },
    {
      key: 'balance',
      title: t('finance.credits.balanceAfter'),
      value: (row) => formatMoney(row.new_balance),
      align: 'right',
    },
  ],
});

/**
 * Créditos a clientes: se otorgan, se abonan y se cancelan, nunca se editan.
 * Todo lo que el cliente debe, abona y le falta se ve aquí y en su ticket.
 */
const credits = defineResource<Credit>({
  key: 'credits',
  path: '/credits/',
  icon: 'hand-coin-outline',
  title: t('finance.credits.title'),
  singular: t('finance.credits.singular'),
  permissions: { view: VIEW_PERMISSION, create: CREATE_PERMISSION },
  describe: (credit) => `${credit.folio} · ${credit.customer_name}`,
  searchPlaceholder: t('finance.credits.search'),
  columns: [
    { key: 'folio', title: t('finance.credits.folio'), value: (credit) => credit.folio },
    {
      key: 'customer',
      title: t('finance.credits.customer'),
      value: (credit) => credit.customer_name,
    },
    {
      key: 'total',
      title: t('finance.credits.total'),
      value: (credit) => formatMoney(credit.total),
      align: 'right',
      hideOnCompact: true,
    },
    balanceColumn,
    stateColumn,
  ],
  fields: [
    {
      name: 'customer_id',
      label: t('finance.credits.customer'),
      type: 'select',
      required: true,
      options: { kind: 'resource', path: '/customers/', query: { credit_enabled: 'true' } },
      helpText: t('finance.credits.customerHelp'),
    },
    {
      name: 'concept',
      label: t('finance.credits.concept'),
      type: 'text',
      required: true,
      maxLength: CONCEPT_MAX,
    },
    {
      name: 'amount',
      label: t('finance.credits.amount'),
      type: 'decimal',
      required: true,
      min: 0,
      prefix: '$',
    },
    {
      name: 'rate',
      label: t('finance.credits.rate'),
      type: 'decimal',
      min: 0,
      max: MAX_RATE,
      suffix: '%',
      helpText: t('finance.credits.rateHelp'),
    },
    {
      name: 'term_type_id',
      label: t('finance.credits.termType'),
      type: 'select',
      required: true,
      defaultValue: TERM_PAYMENTS,
      options: { kind: 'catalog', name: 'credit_term_types' },
    },
    {
      name: 'number_of_payments',
      label: t('finance.credits.numberOfPayments'),
      type: 'integer',
      required: true,
      min: 1,
      max: MAX_PAYMENTS,
      visibleWhen: { field: 'term_type_id', equals: TERM_PAYMENTS },
    },
    {
      name: 'frequency_id',
      label: t('finance.credits.frequency'),
      type: 'select',
      required: true,
      options: { kind: 'catalog', name: 'payment_frequencies' },
      visibleWhen: { field: 'term_type_id', equals: TERM_PAYMENTS },
    },
    {
      name: 'deadline',
      label: t('finance.credits.deadline'),
      type: 'date',
      required: true,
      visibleWhen: { field: 'term_type_id', equals: TERM_DEADLINE },
    },
  ],
  details: [
    { key: 'customer', title: t('finance.credits.customer'), value: (c) => c.customer_name },
    { key: 'concept', title: t('finance.credits.concept'), value: (c) => c.concept },
    { key: 'amount', title: t('finance.credits.amount'), value: (c) => formatMoney(c.amount) },
    {
      key: 'interest',
      title: t('finance.credits.interest'),
      value: (c) =>
        t('finance.credits.interestValue', {
          rate: formatRate(c.rate),
          amount: formatMoney(c.interest),
        }),
    },
    { key: 'total', title: t('finance.credits.total'), value: (c) => formatMoney(c.total) },
    { key: 'paid', title: t('finance.credits.paid'), value: (c) => formatMoney(c.paid) },
    balanceColumn,
    {
      key: 'term',
      title: t('finance.credits.term'),
      value: (c, { catalogs }) =>
        termText(c, catalogRow(catalogs, 'payment_frequencies', c.frequency_id ?? 0)?.name),
    },
    {
      key: 'granted',
      title: t('finance.credits.grantedAt'),
      value: (c) => formatDate(c.granted_at),
    },
    stateColumn,
  ],
  sections: [schedule, payments],
  actions: [
    {
      key: 'pay',
      label: t('finance.credits.pay'),
      icon: 'cash-plus',
      permission: PAY_PERMISSION,
      available: (credit) => credit.state_id === STATE_CURRENT,
      doneMessage: t('finance.credits.paymentDone'),
      fields: [
        {
          name: 'amount',
          label: t('finance.credits.payment'),
          type: 'decimal',
          required: true,
          min: 0,
          prefix: '$',
        },
        {
          name: 'payment_type_id',
          label: t('finance.credits.paymentType'),
          type: 'select',
          required: true,
          defaultValue: PAYMENT_TYPE_CASH,
          options: { kind: 'catalog', name: 'payment_types', exclude: [PAYMENT_TYPE_CREDIT] },
        },
        {
          name: 'reference',
          label: t('finance.credits.reference'),
          type: 'text',
          maxLength: REFERENCE_MAX,
          helpText: t('finance.credits.referenceHelp'),
        },
        { name: 'notes', label: t('field.notes'), type: 'multiline' },
      ],
    },
    {
      key: 'cancel',
      label: t('finance.credits.cancel'),
      icon: 'close-circle-outline',
      permission: CANCEL_PERMISSION,
      variant: 'danger',
      // Un crédito con abonos ya no se cancela: el dinero recibido queda registrado.
      available: (credit) => credit.state_id === STATE_CURRENT && credit.payments.length === 0,
      doneMessage: t('finance.credits.cancelled'),
      fields: [
        {
          name: 'reason',
          label: t('finance.credits.reason'),
          type: 'text',
          required: true,
          maxLength: REASON_MAX,
        },
      ],
    },
  ],
  documents: [{ key: 'ticket', label: t('finance.credits.ticket'), icon: 'receipt-text-outline' }],
});

// --- Cartera: cada cliente con el crédito activo, deba o no -----------------------

function limitText(account: CreditAccount): string {
  return Number(account.credit_limit) > 0
    ? formatMoney(account.credit_limit)
    : t('finance.accounts.noLimit');
}

const accountColumns: ColumnConfig<CreditAccount>[] = [
  { key: 'name', title: t('finance.credits.customer'), value: (account) => account.name },
  {
    key: 'balance',
    title: t('finance.accounts.balance'),
    value: (account) => formatMoney(account.balance),
    tone: (account) => (Number(account.balance) > 0 ? 'warning' : 'success'),
    align: 'right',
  },
  {
    key: 'available',
    title: t('finance.accounts.available'),
    value: (account) =>
      account.available === null ? t('finance.accounts.noLimit') : formatMoney(account.available),
    align: 'right',
    hideOnCompact: true,
  },
  { key: 'limit', title: t('finance.accounts.limit'), value: limitText, hideOnCompact: true },
  {
    key: 'rate',
    title: t('finance.accounts.rate'),
    value: (account) => formatRate(account.credit_rate),
    hideOnCompact: true,
  },
];

const accountCredits = defineRelated<CreditAccount, Credit>({
  key: 'credits',
  title: t('finance.accounts.credits'),
  permission: VIEW_PERMISSION,
  path: '/credits/',
  query: (account) => ({ customer_id: account.id }),
  itemKey: (credit) => credit.id ?? credit.folio,
  columns: [
    { key: 'folio', title: t('finance.credits.folio'), value: (credit) => credit.folio },
    { key: 'concept', title: t('finance.credits.concept'), value: (credit) => credit.concept },
    balanceColumn,
    stateColumn,
  ],
  emptyText: t('finance.accounts.creditsEmpty'),
  href: (credit) => `${CREDITS_PATH}/${credit.id}`,
});

/**
 * Los clientes que pueden comprar a crédito aparecen aquí desde que se les
 * activa, aunque todavía no deban nada; desde aquí se les da un crédito.
 */
const accounts = defineResource<CreditAccount>({
  key: 'accounts',
  path: '/credit-accounts/',
  icon: 'account-cash-outline',
  title: t('finance.accounts.title'),
  singular: t('finance.accounts.singular'),
  permissions: { view: VIEW_PERMISSION },
  describe: (account) => account.name,
  searchPlaceholder: t('finance.accounts.search'),
  columns: accountColumns,
  details: [
    ...accountColumns
      .filter((column) => column.key !== 'name')
      .map((column) => ({
        ...column,
        hideOnCompact: false,
      })),
    {
      key: 'active',
      title: t('finance.accounts.activeCredits'),
      value: (account) => String(account.active_credits),
    },
  ],
  fields: [],
  related: [accountCredits],
  links: [
    {
      key: 'grant',
      label: t('finance.accounts.grant'),
      icon: 'cash-plus',
      permission: CREATE_PERMISSION,
      href: (account) => `${CREDITS_PATH}/new?customer_id=${account.id}`,
    },
  ],
});

export const financeModule: ModuleConfig = {
  key: 'finance',
  label: t('finance.title'),
  resources: [accounts, credits],
};
