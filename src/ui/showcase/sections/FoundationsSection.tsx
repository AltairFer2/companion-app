import { t } from '@/core/i18n';

import { Badge } from '../../data/Badge';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { Icon } from '../../icons/Icon';
import { Card } from '../../layout/Card';
import { Columns } from '../../layout/Columns';
import { Divider } from '../../layout/Divider';
import { Screen } from '../../layout/Screen';
import { ScrollArea } from '../../layout/ScrollArea';
import { Row } from '../../layout/Stack';
import { Heading } from '../../typography/Heading';
import { Text } from '../../typography/Text';
import { SAMPLE_CATEGORY_LABELS, SAMPLE_PRODUCTS } from '../sampleData';

/** Texto, encabezados, superficies, iconos y primitivas de acomodo. */
export function FoundationsSection() {
  const breakpoint = useBreakpoint();

  return (
    <Screen
      subtitle={t('showcase.foundations.subtitle')}
      testID="showcase-foundations"
      title={t('showcase.foundations.title')}
    >
      <Card title={t('showcase.foundations.typography')}>
        <Heading level={1}>{t('showcase.foundations.headingSample', { level: 1 })}</Heading>
        <Heading level={2}>{t('showcase.foundations.headingSample', { level: 2 })}</Heading>
        <Heading level={3}>{t('showcase.foundations.headingSample', { level: 3 })}</Heading>
        <Heading level={4}>{t('showcase.foundations.headingSample', { level: 4 })}</Heading>
        <Divider />
        <Text size="lg">{t('showcase.foundations.textLarge')}</Text>
        <Text>{t('showcase.foundations.textBody')}</Text>
        <Text size="sm" tone="muted">
          {t('showcase.foundations.textMuted')}
        </Text>
        <Row gap="md" wrap>
          <Text tone="primary" weight="semibold">
            {t('showcase.tone.primary')}
          </Text>
          <Text tone="success" weight="semibold">
            {t('showcase.tone.success')}
          </Text>
          <Text tone="warning" weight="semibold">
            {t('showcase.tone.warning')}
          </Text>
          <Text tone="danger" weight="semibold">
            {t('showcase.tone.danger')}
          </Text>
          <Text tone="info" weight="semibold">
            {t('showcase.tone.info')}
          </Text>
        </Row>
      </Card>

      <Card title={t('showcase.foundations.badgesAndIcons')}>
        <Row gap="sm" wrap>
          <Badge label={t('showcase.tone.neutral')} />
          <Badge label={t('showcase.tone.primary')} tone="primary" />
          <Badge label={t('showcase.tone.success')} tone="success" />
          <Badge label={t('showcase.tone.warning')} tone="warning" />
          <Badge label={t('showcase.tone.danger')} tone="danger" />
          <Badge label={t('showcase.tone.info')} tone="info" />
        </Row>
        <Row gap="md" wrap>
          <Icon name="cash-register" size="lg" tone="primary" />
          <Icon name="barcode-scan" size="lg" />
          <Icon name="package-variant-closed" size="lg" tone="muted" />
          <Icon name="check-circle" size="lg" tone="success" />
          <Icon name="alert" size="lg" tone="warning" />
          <Icon name="alert-circle" size="lg" tone="danger" />
          <Icon
            accessibilityLabel={t('showcase.foundations.printerIcon')}
            name="printer"
            size="xl"
            tone="info"
          />
        </Row>
      </Card>

      <Card title={t('showcase.foundations.layout')}>
        <Text tone="muted">{t('showcase.foundations.layoutHelp')}</Text>
        <Row align="center" gap="sm">
          <Text>{t('showcase.foundations.currentBreakpoint')}</Text>
          <Badge label={t(`showcase.breakpoint.${breakpoint}`)} tone="primary" />
        </Row>
        <Columns>
          <Card padding="sm">
            <Text weight="semibold">{t('showcase.foundations.columnSample', { index: 1 })}</Text>
          </Card>
          <Card padding="sm">
            <Text weight="semibold">{t('showcase.foundations.columnSample', { index: 2 })}</Text>
          </Card>
          <Card padding="sm">
            <Text weight="semibold">{t('showcase.foundations.columnSample', { index: 3 })}</Text>
          </Card>
        </Columns>
      </Card>

      <Card title={t('showcase.foundations.scrollArea')}>
        <ScrollArea gap="sm" horizontal>
          {SAMPLE_PRODUCTS.map((product) => (
            <Card key={product.id} padding="sm">
              <Text numberOfLines={1} weight="semibold">
                {product.name}
              </Text>
              <Text size="sm" tone="muted">
                {SAMPLE_CATEGORY_LABELS[product.category]}
              </Text>
            </Card>
          ))}
        </ScrollArea>
      </Card>
    </Screen>
  );
}
