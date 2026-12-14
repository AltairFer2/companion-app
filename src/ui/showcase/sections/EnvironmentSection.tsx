import { ConfigError, getConfig } from '@/core/config';
import type { AppConfig } from '@/core/config';
import { t } from '@/core/i18n';

import { Badge } from '../../data/Badge';
import { ErrorState } from '../../feedback/states';
import { Card } from '../../layout/Card';
import { Screen } from '../../layout/Screen';
import { Row } from '../../layout/Stack';
import { Text } from '../../typography/Text';

type ConfigResult = { config: AppConfig } | { errorMessage: string };

function readConfig(): ConfigResult {
  try {
    return { config: getConfig() };
  } catch (error) {
    // Solo se traduce a pantalla el error de configuración; cualquier otro es un defecto y debe verse.
    if (error instanceof ConfigError) {
      return { errorMessage: error.message };
    }
    throw error;
  }
}

/** Entorno y URL de la API leídos de las variables `EXPO_PUBLIC_*`. */
export function EnvironmentSection() {
  const result = readConfig();

  return (
    <Screen
      subtitle={t('showcase.environment.subtitle')}
      testID="showcase-environment"
      title={t('showcase.environment.title')}
    >
      {'config' in result ? (
        <Card gap="md">
          <Row gap="sm" justify="between" wrap>
            <Text tone="muted">{t('showcase.environment.env')}</Text>
            <Badge label={result.config.env} tone="primary" />
          </Row>
          <Row gap="sm" justify="between" wrap>
            <Text tone="muted">{t('showcase.environment.apiUrl')}</Text>
            <Text>{result.config.apiUrl}</Text>
          </Row>
        </Card>
      ) : (
        <Card>
          <ErrorState message={result.errorMessage} title={t('showcase.environment.errorTitle')} />
        </Card>
      )}
    </Screen>
  );
}
