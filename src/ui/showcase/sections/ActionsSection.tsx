import { useState } from 'react';

import { t } from '@/core/i18n';

import { Button } from '../../actions/Button';
import { IconButton } from '../../actions/IconButton';
import { Card } from '../../layout/Card';
import { Screen } from '../../layout/Screen';
import { Row } from '../../layout/Stack';
import { Text } from '../../typography/Text';

/** Botones con texto y botones de icono, con sus variantes, tamaños y estados. */
export function ActionsSection() {
  const [pressCount, setPressCount] = useState(0);
  const countPress = () => setPressCount((count) => count + 1);

  return (
    <Screen
      subtitle={t('showcase.actions.subtitle')}
      testID="showcase-actions"
      title={t('showcase.actions.title')}
    >
      <Card title={t('showcase.actions.variants')}>
        <Row gap="sm" wrap>
          <Button label={t('showcase.actions.primary')} onPress={countPress} />
          <Button
            label={t('showcase.actions.secondary')}
            onPress={countPress}
            variant="secondary"
          />
          <Button label={t('showcase.actions.danger')} onPress={countPress} variant="danger" />
          <Button label={t('showcase.actions.ghost')} onPress={countPress} variant="ghost" />
        </Row>
        <Text tone="muted">{t('showcase.actions.pressCount', { count: pressCount })}</Text>
      </Card>

      <Card title={t('showcase.actions.sizes')}>
        <Row gap="sm" wrap>
          <Button label={t('showcase.actions.small')} onPress={countPress} size="sm" />
          <Button label={t('showcase.actions.medium')} onPress={countPress} />
          <Button
            icon="cash-register"
            label={t('showcase.actions.large')}
            onPress={countPress}
            size="lg"
          />
        </Row>
      </Card>

      <Card title={t('showcase.actions.states')}>
        <Row gap="sm" wrap>
          <Button icon="content-save" label={t('showcase.actions.withIcon')} onPress={countPress} />
          <Button label={t('showcase.actions.loading')} loading onPress={countPress} />
          <Button disabled label={t('showcase.actions.disabled')} onPress={countPress} />
          <Button
            disabled
            label={t('showcase.actions.disabled')}
            onPress={countPress}
            variant="secondary"
          />
        </Row>
      </Card>

      <Card title={t('showcase.actions.iconButtons')}>
        <Row gap="sm" wrap>
          <IconButton
            accessibilityLabel={t('showcase.actions.edit')}
            icon="pencil"
            onPress={countPress}
          />
          <IconButton
            accessibilityLabel={t('showcase.actions.print')}
            icon="printer"
            onPress={countPress}
            variant="secondary"
          />
          <IconButton
            accessibilityLabel={t('showcase.actions.add')}
            icon="plus"
            onPress={countPress}
            size="lg"
            variant="primary"
          />
          <IconButton
            accessibilityLabel={t('showcase.actions.inactivate')}
            icon="archive-arrow-down"
            onPress={countPress}
            variant="danger"
          />
          <IconButton
            accessibilityLabel={t('showcase.actions.loading')}
            icon="sync"
            loading
            onPress={countPress}
            variant="secondary"
          />
          <IconButton
            accessibilityLabel={t('showcase.actions.disabled')}
            disabled
            icon="pencil"
            onPress={countPress}
          />
        </Row>
      </Card>
    </Screen>
  );
}
