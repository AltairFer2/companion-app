import type { Schemas } from '@/core/api';
import { t } from '@/core/i18n';
import type { ModuleConfig } from '@/resources';
import { defineResource } from '@/resources';

const NAME_MAX = 150;
const PHONE_MAX = 20;

const customers = defineResource<Schemas['Customer']>({
  key: 'customers',
  path: '/customers/',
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
    { name: 'notes', label: t('field.notes'), type: 'multiline' },
  ],
});

export const customersModule: ModuleConfig = {
  key: 'customers',
  label: t('customers.title'),
  resources: [customers],
};
