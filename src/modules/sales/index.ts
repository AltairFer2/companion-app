import type { Schemas } from '@/core/api';
import { catalogRow } from '@/core/catalogs';
import { t } from '@/core/i18n';
import type { LocalTable } from '@/core/sync';
import type { ModuleConfig } from '@/resources';
import { defineResource } from '@/resources';

import { PAYMENT_METHODS_PATH, SALE_LOCAL_TABLES } from './saleData';
import { saleHistory } from './saleHistory';

export { saleHistory } from './saleHistory';
export { SaleProvider } from './SaleProvider';
export { SALE_PERMISSION, SaleScreen } from './SaleScreen';

const NAME_MAX = 60;

const LOCAL_PAYMENT_METHODS: LocalTable = {
  table: 'ope_metodo_pago',
  fields: {
    name: { column: 'nombre', type: 'text' },
    payment_type_id: { column: 'id_tipo_metodo_pago_fk', type: 'integer' },
  },
  seededOnList: true,
};

const paymentMethods = defineResource<Schemas['PaymentMethod']>({
  key: 'payment-methods',
  path: PAYMENT_METHODS_PATH,
  local: LOCAL_PAYMENT_METHODS,
  icon: 'credit-card-outline',
  title: t('sales.paymentMethods.title'),
  singular: t('sales.paymentMethods.singular'),
  permissions: {
    view: 'ventas.metodo_pago.ver',
    create: 'ventas.metodo_pago.crear',
    update: 'ventas.metodo_pago.editar',
    deactivate: 'ventas.metodo_pago.inactivar',
  },
  describe: (method) => method.name,
  columns: [
    { key: 'name', title: t('field.name'), value: (method) => method.name },
    {
      key: 'type',
      title: t('sales.paymentMethods.type'),
      value: (method, { catalogs }) =>
        catalogRow(catalogs, 'payment_types', method.payment_type_id)?.name ?? '',
    },
  ],
  fields: [
    { name: 'name', label: t('field.name'), type: 'text', required: true, maxLength: NAME_MAX },
    {
      name: 'payment_type_id',
      label: t('sales.paymentMethods.type'),
      type: 'select',
      required: true,
      options: { kind: 'catalog', name: 'payment_types' },
      helpText: t('sales.paymentMethods.typeHelp'),
    },
  ],
});

export const salesModule: ModuleConfig = {
  key: 'sales',
  label: t('sales.title'),
  resources: [saleHistory, paymentMethods],
  localTables: SALE_LOCAL_TABLES,
};
