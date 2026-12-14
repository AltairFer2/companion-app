import { errorMessage } from '@/core/api';
import { useSessionStore, useSessionSummary } from '@/core/auth';
import { ResourceFormScreen } from '@/resources';
import { useToast } from '@/ui';

import { businessResource } from './business';

export interface BusinessScreenProps {
  /** A dónde regresa «Cancelar» cuando no hay pantalla anterior. */
  basePath: string;
}

/**
 * Datos del negocio: logotipo, nombre, giro, zona horaria, teléfono y
 * dirección. Al guardar se refresca la sesión, que es de donde el menú toma
 * el nombre y el logotipo.
 */
export function BusinessScreen({ basePath }: BusinessScreenProps) {
  const summary = useSessionSummary();
  const store = useSessionStore();
  const { showToast } = useToast();

  if (!summary) {
    return null;
  }

  function refreshSession() {
    store
      .reloadSummary()
      .catch((error: unknown) => showToast({ message: errorMessage(error), tone: 'danger' }));
  }

  return (
    <ResourceFormScreen
      basePath={basePath}
      config={businessResource}
      id={summary.business.id}
      onSaved={refreshSession}
    />
  );
}
