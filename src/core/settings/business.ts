import type { Schemas } from '@/core/api';
import { catalogRow } from '@/core/catalogs';
import { t } from '@/core/i18n';
import { defineResource } from '@/resources';

/** Límites que ya valida la API; repetirlos aquí avisa antes de enviar. */
const BUSINESS_NAME_MAX = 150;
const PHONE_MAX = 16;

export const BUSINESS_VIEW_PERMISSION = 'organizacion.negocio.ver';
export const BUSINESS_EDIT_PERMISSION = 'organizacion.negocio.editar';

/**
 * El negocio de la sesión. Es un registro único: no tiene lista ni alta, solo
 * el formulario de sus datos (`BusinessScreen`).
 */
export const businessResource = defineResource<Schemas['Business']>({
  key: 'business',
  path: '/businesses/',
  icon: 'storefront-outline',
  title: t('business.title'),
  singular: t('business.singular'),
  permissions: { view: BUSINESS_VIEW_PERMISSION, update: BUSINESS_EDIT_PERMISSION },
  describe: (business) => business.name,
  columns: [
    { key: 'name', title: t('field.name'), value: (business) => business.name },
    {
      key: 'type',
      title: t('auth.register.businessType'),
      value: (business, { catalogs }) =>
        catalogRow(catalogs, 'business_types', business.business_type_id)?.name ?? '',
    },
  ],
  fields: [
    {
      name: 'logo_url',
      label: t('business.logo'),
      type: 'image',
      helpText: t('business.logoHelp'),
    },
    {
      name: 'name',
      label: t('field.name'),
      type: 'text',
      required: true,
      maxLength: BUSINESS_NAME_MAX,
    },
    {
      name: 'business_type_id',
      label: t('auth.register.businessType'),
      type: 'select',
      required: true,
      options: { kind: 'catalog', name: 'business_types' },
    },
    {
      name: 'time_zone_id',
      label: t('auth.register.timeZone'),
      type: 'select',
      required: true,
      options: { kind: 'catalog', name: 'time_zones' },
      helpText: t('auth.register.timeZoneHelp'),
    },
    { name: 'phone', label: t('business.phone'), type: 'phone', maxLength: PHONE_MAX },
    {
      name: 'address',
      label: t('business.address'),
      type: 'multiline',
      helpText: t('business.addressHelp'),
    },
  ],
});
