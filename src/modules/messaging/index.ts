import type { Schemas } from '@/core/api';
import { t } from '@/core/i18n';
import type { ModuleConfig } from '@/resources';
import { defineResource } from '@/resources';

/** Límites que ya valida la API; repetirlos aquí avisa antes de enviar. */
const NAME_MAX = 80;
const EDGE_TEXT_MAX = 500;
const BODY_MAX = 2000;

/** Solo se abre para editarla: quien no puede cambiarla no la ve en el menú. */
const EDIT_PERMISSION = 'mensajeria.plantilla.editar';

/** Lo que la API sustituye en el texto con los datos de cada venta. */
const VARIABLES = ['negocio', 'sucursal', 'cliente', 'folio', 'fecha', 'items', 'total']
  .map((name) => `{{${name}}}`)
  .join(', ');

/** Con qué texto sale por WhatsApp el ticket de cada venta. Una plantilla por negocio. */
const ticketTemplate = defineResource<Schemas['TicketTemplate']>({
  key: 'ticket-template',
  path: '/ticket-templates/',
  icon: 'message-text-outline',
  title: t('messaging.template.title'),
  singular: t('messaging.template.singular'),
  permissions: { view: EDIT_PERMISSION, update: EDIT_PERMISSION },
  single: true,
  describe: (template) => template.name,
  columns: [{ key: 'name', title: t('field.name'), value: (template) => template.name }],
  fields: [
    { name: 'name', label: t('field.name'), type: 'text', required: true, maxLength: NAME_MAX },
    {
      name: 'header',
      label: t('messaging.template.header'),
      type: 'multiline',
      maxLength: EDGE_TEXT_MAX,
    },
    {
      name: 'body',
      label: t('messaging.template.body'),
      type: 'multiline',
      tall: true,
      required: true,
      maxLength: BODY_MAX,
      helpText: t('messaging.template.bodyHelp', { variables: VARIABLES }),
    },
    {
      name: 'footer',
      label: t('messaging.template.footer'),
      type: 'multiline',
      maxLength: EDGE_TEXT_MAX,
    },
  ],
  preview: {
    path: '/ticket-previews/',
    label: t('messaging.template.preview'),
    icon: 'eye-outline',
    fields: ['header', 'body', 'footer'],
  },
});

export const messagingModule: ModuleConfig = {
  key: 'messaging',
  label: t('messaging.title'),
  resources: [ticketTemplate],
};
