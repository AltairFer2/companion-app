import { errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/ui';

import { useResourceList, useSingleOffline } from './data';
import { ResourceFormScreen } from './ResourceFormScreen';
import type { ResourceConfig, ResourceRow } from './types';

export interface ResourceSingleScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** A dónde regresa «Cancelar» cuando no hay pantalla anterior. */
  backPath: string;
}

const FIRST_PAGE = 1;
const NO_SEARCH = '';

/** Al guardar, la pantalla se queda en el formulario: no hay lista a la cual volver. */
const stay = () => undefined;

/**
 * El único registro de un recurso (`ResourceConfig.single`), directo en su
 * formulario. Su id se conoce al pedir la lista, que es también cuando la API lo
 * crea si el negocio todavía no lo tiene.
 */
export function ResourceSingleScreen<Row extends ResourceRow>({
  config,
  backPath,
}: ResourceSingleScreenProps<Row>) {
  const list = useResourceList(config, FIRST_PAGE, NO_SEARCH);
  const offline = useSingleOffline(config);
  const id = list.data?.results.at(0)?.id;

  if (id !== undefined) {
    return <ResourceFormScreen basePath={backPath} config={config} id={id} onSaved={stay} />;
  }
  return (
    <Screen title={config.title}>
      {offline ? (
        <EmptyState
          description={t('resource.singleOffline', { title: config.title })}
          icon="cloud-off-outline"
          title={t('sync.offlineTitle')}
        />
      ) : list.isPending ? (
        <LoadingState />
      ) : (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      )}
    </Screen>
  );
}
