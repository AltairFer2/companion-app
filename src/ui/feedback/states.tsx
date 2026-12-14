import { View } from 'react-native';

import { t } from '@/core/i18n';

import { Button } from '../actions/Button';
import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { Spinner } from '../internal/Spinner';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';

const STATE_CONTAINER_CLASS = 'items-center justify-center gap-3 p-6';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: IconName;
  /** Texto del botón que ayuda a salir del estado vacío. Requiere `onAction`. */
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
}

/** Lo que se muestra cuando una lista o una búsqueda no tiene resultados. */
export function EmptyState({
  title,
  description,
  icon = 'tray',
  actionLabel,
  onAction,
  testID,
}: EmptyStateProps) {
  return (
    <View className={STATE_CONTAINER_CLASS} testID={testID}>
      <Icon name={icon} size="xl" tone="muted" />
      <Heading align="center" level={3}>
        {title}
      </Heading>
      {description ? (
        <Text align="center" tone="muted">
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

export interface LoadingStateProps {
  /** Qué se está cargando. Por omisión, «Cargando…». */
  label?: string;
  testID?: string;
}

/** Lo que se muestra mientras llega el contenido. */
export function LoadingState({ label = t('common.loading'), testID }: LoadingStateProps) {
  return (
    <View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      className={STATE_CONTAINER_CLASS}
      role="progressbar"
      testID={testID}
    >
      <Spinner size="large" />
      <Text tone="muted">{label}</Text>
    </View>
  );
}

export interface ErrorStateProps {
  /** Qué falló, en palabras del usuario. */
  message: string;
  title?: string;
  /** Si se pasa, se ofrece un botón para volver a intentar. */
  onRetry?: () => void;
  retryLabel?: string;
  testID?: string;
}

/** Lo que se muestra cuando el contenido no se pudo obtener. */
export function ErrorState({
  message,
  title = t('error.title'),
  onRetry,
  retryLabel = t('common.retry'),
  testID,
}: ErrorStateProps) {
  return (
    <View
      accessibilityLiveRegion="assertive"
      className={STATE_CONTAINER_CLASS}
      role="alert"
      testID={testID}
    >
      <Icon name="alert-circle" size="xl" tone="danger" />
      <Heading align="center" level={3}>
        {title}
      </Heading>
      <Text align="center" tone="muted">
        {message}
      </Text>
      {onRetry ? (
        <Button icon="refresh" label={retryLabel} onPress={onRetry} variant="secondary" />
      ) : null}
    </View>
  );
}
