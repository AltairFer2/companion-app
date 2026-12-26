import type { Schemas } from '@/core/api';
import { formatDate, formatMoney, formatRate } from '@/core/format';
import { t } from '@/core/i18n';
import type { LocalFields, LocalTable } from '@/core/sync';
import type { ModuleConfig } from '@/resources';
import { defineRelated, defineResource, defineSummary } from '@/resources';

const NAME_MAX = 150;
const PHONE_MAX = 20;
const MAX_CREDIT_RATE = 30;
const MAX_DISCOUNT = 50;
/** El crédito, su límite y su tasa, y el VIP con su descuento, los decide el dueño o el gerente. */
/** El permiso que la API pide para activar o ajustar el crédito de un cliente. */
export const CONFIGURE_CREDIT = 'clientes.credito.configurar';
/** Los campos del cliente que deciden su crédito: si puede deber, hasta cuánto y con qué tasa. */
export const CUSTOMER_CREDIT_FIELDS: readonly string[] = [
  'credit_enabled',
  'credit_limit',
  'credit_rate',
];
const VIEW_SALES = 'ventas.venta.ver';

type Customer = Schemas['Customer'];
type Consumption = Schemas['CustomerConsumption'];
type Credit = Schemas['Credit'];

const VIEW_CREDITS = 'finanzas.credito.ver';
const GRANT_CREDIT = 'finanzas.credito.crear';
/** Pantalla de créditos en la app. */
const CREDITS_PATH = '/finance/credits';

/** Los créditos del cliente: cada renglón abre el crédito con sus abonos y su ticket. */
const credits = defineRelated<Customer, Credit>({
  key: 'credits',
  title: t('customers.credits'),
  permission: VIEW_CREDITS,
  path: '/credits/',
  query: (customer) => ({ customer_id: customer.id ?? '' }),
  itemKey: (credit) => credit.id ?? credit.folio,
  columns: [
    { key: 'folio', title: t('finance.credits.folio'), value: (credit) => credit.folio },
    { key: 'concept', title: t('finance.credits.concept'), value: (credit) => credit.concept },
    {
      key: 'total',
      title: t('finance.credits.total'),
      value: (credit) => formatMoney(credit.total),
      align: 'right',
    },
    {
      key: 'balance',
      title: t('finance.credits.balance'),
      value: (credit) => formatMoney(credit.balance),
      tone: (credit) => (credit.balance > 0 ? 'warning' : 'success'),
      align: 'right',
    },
  ],
  emptyText: t('customers.creditsEmpty'),
  href: (credit) => `${CREDITS_PATH}/${credit.id}`,
});

/** Cuánto ha comprado el cliente, de contado y a crédito: con eso se decide si es VIP. */
const consumption = defineSummary<Customer, Consumption>({
  key: 'consumption',
  title: t('customers.consumption'),
  permission: VIEW_SALES,
  path: '/sales/customer-summary/',
  query: (customer) => ({ customer_id: customer.id ?? '' }),
  items: [
    { key: 'total', title: t('customers.consumptionTotal'), value: (c) => formatMoney(c.total) },
    { key: 'cash', title: t('customers.cash'), value: (c) => formatMoney(c.cash) },
    { key: 'credit', title: t('customers.onCredit'), value: (c) => formatMoney(c.credit) },
    { key: 'purchases', title: t('customers.purchases'), value: (c) => String(c.purchases) },
    {
      key: 'last',
      title: t('customers.lastPurchase'),
      value: (c) => (c.last_purchase_at ? formatDate(c.last_purchase_at) : t('common.emptyValue')),
    },
    {
      key: 'interest',
      title: t('customers.creditInterest'),
      value: (c) => formatMoney(c.credit_interest),
    },
    { key: 'paid', title: t('customers.creditPaid'), value: (c) => formatMoney(c.credit_paid) },
    {
      key: 'balance',
      title: t('customers.balance'),
      value: (c) => formatMoney(c.balance),
      tone: (c) => (Number(c.balance) > 0 ? 'warning' : 'neutral'),
    },
  ],
});

/**
 * Con qué se calcula el descuento de un cliente al venderle. Bajan con el cliente
 * y solo se leen: Clientes sin conexión sigue mostrando y cambiando el nombre.
 */
export const CUSTOMER_DISCOUNT_FIELDS: LocalFields = {
  is_vip: { column: 'es_vip', type: 'boolean' },
  discount_rate: { column: 'porcentaje_descuento', type: 'text' },
};

/**
 * En el dispositivo solo vive el nombre. El teléfono y el correo nunca bajan: se
 * piden a la API, con conexión y con permiso, y no se guardan aquí ni viajan en
 * la cola. Lo demás del cliente también se consulta con conexión.
 */
const LOCAL_CUSTOMERS: LocalTable = {
  table: 'ope_cliente',
  fields: { name: { column: 'nombre', type: 'text' } },
  readOnly: CUSTOMER_DISCOUNT_FIELDS,
  search: ['name'],
  partial: true,
};

export const customers = defineResource<Customer>({
  key: 'customers',
  path: '/customers/',
  local: LOCAL_CUSTOMERS,
  importable: true,
  icon: 'account-group-outline',
  title: t('customers.title'),
  singular: t('customers.singular'),
  permissions: {
    view: 'clientes.cliente.ver',
    create: 'clientes.cliente.crear',
    update: 'clientes.cliente.editar',
    deactivate: 'clientes.cliente.inactivar',
  },
  describe: (customer) => customer.name,
  searchPlaceholder: t('customers.search'),
  columns: [
    { key: 'name', title: t('field.name'), value: (customer) => customer.name },
    { key: 'phone', title: t('customers.phone'), value: (customer) => customer.phone ?? '' },
    {
      key: 'email',
      title: t('customers.email'),
      value: (customer) => customer.email ?? '',
      hideOnCompact: true,
    },
    {
      key: 'whatsapp',
      title: t('customers.whatsappColumn'),
      value: (customer) => (customer.accepts_whatsapp ? t('common.yes') : t('common.no')),
      tone: (customer) => (customer.accepts_whatsapp ? 'success' : 'neutral'),
      hideOnCompact: true,
    },
    {
      key: 'credit',
      title: t('customers.creditColumn'),
      value: (customer) => (customer.credit_enabled ? t('common.yes') : t('common.no')),
      tone: (customer) => (customer.credit_enabled ? 'info' : 'neutral'),
      hideOnCompact: true,
    },
    {
      key: 'vip',
      title: t('customers.vipColumn'),
      value: (customer) =>
        customer.is_vip ? formatRate(customer.discount_rate ?? 0) : t('common.no'),
      tone: (customer) => (customer.is_vip ? 'success' : 'neutral'),
      hideOnCompact: true,
    },
  ],
  fields: [
    { name: 'name', label: t('field.name'), type: 'text', required: true, maxLength: NAME_MAX },
    {
      name: 'phone',
      label: t('customers.phone'),
      type: 'phone',
      maxLength: PHONE_MAX,
      helpText: t('customers.phoneHelp'),
    },
    { name: 'email', label: t('customers.email'), type: 'email' },
    {
      name: 'accepts_whatsapp',
      label: t('customers.acceptsWhatsapp'),
      type: 'switch',
      helpText: t('customers.acceptsWhatsappHelp'),
    },
    {
      name: 'credit_enabled',
      label: t('customers.creditEnabled'),
      type: 'switch',
      helpText: t('customers.creditEnabledHelp'),
      permission: CONFIGURE_CREDIT,
    },
    {
      name: 'credit_limit',
      label: t('customers.creditLimit'),
      type: 'decimal',
      min: 0,
      prefix: '$',
      helpText: t('customers.creditLimitHelp'),
      permission: CONFIGURE_CREDIT,
      visibleWhen: { field: 'credit_enabled', equals: true },
    },
    {
      name: 'credit_rate',
      label: t('customers.creditRate'),
      type: 'decimal',
      min: 0,
      max: MAX_CREDIT_RATE,
      suffix: '%',
      helpText: t('customers.creditRateHelp'),
      permission: CONFIGURE_CREDIT,
      visibleWhen: { field: 'credit_enabled', equals: true },
    },
    {
      name: 'is_vip',
      label: t('customers.isVip'),
      type: 'switch',
      helpText: t('customers.isVipHelp'),
      permission: CONFIGURE_CREDIT,
    },
    {
      name: 'discount_rate',
      label: t('customers.discountRate'),
      type: 'decimal',
      min: 0,
      max: MAX_DISCOUNT,
      suffix: '%',
      helpText: t('customers.discountRateHelp'),
      permission: CONFIGURE_CREDIT,
      visibleWhen: { field: 'is_vip', equals: true },
    },
    { name: 'notes', label: t('field.notes'), type: 'multiline' },
  ],
  summaries: [consumption],
  related: [credits],
  links: [
    {
      key: 'grant',
      label: t('finance.accounts.grant'),
      icon: 'cash-plus',
      permission: GRANT_CREDIT,
      href: (customer) => `${CREDITS_PATH}/new?customer_id=${customer.id}`,
      available: (customer) => customer.credit_enabled === true,
    },
  ],
});

export const customersModule: ModuleConfig = {
  key: 'customers',
  label: t('customers.title'),
  resources: [customers],
};
