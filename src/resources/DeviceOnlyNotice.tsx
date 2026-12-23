import { t } from '@/core/i18n';
import { Banner } from '@/ui';

import type { ResourceConfig } from './types';

export interface DeviceOnlyNoticeProps {
  config: ResourceConfig<any>;
  /** Los campos que guarda el dispositivo: los únicos que se ven sin conexión. */
  fields: ReadonlySet<string>;
}

/**
 * Avisa que, sin conexión, de este recurso solo está lo que guarda el
 * dispositivo. Lo demás no se muestra vacío: no se muestra.
 */
export function DeviceOnlyNotice({ config, fields }: DeviceOnlyNoticeProps) {
  const labels = config.fields.filter((field) => fields.has(field.name)).map(({ label }) => label);
  return (
    <Banner
      message={t('resource.deviceOnly', { fields: labels.join(', ') })}
      testID="resource-device-only"
      title={t('sync.offlineTitle')}
      tone="warning"
    />
  );
}
