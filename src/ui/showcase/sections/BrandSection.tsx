import { t } from '@/core/i18n';

import { BrandLogo } from '../../brand/BrandLogo';
import { GoogleButton } from '../../brand/GoogleButton';
import { useToast } from '../../feedback/Toast';
import { Card } from '../../layout/Card';
import { Columns } from '../../layout/Columns';
import { Screen } from '../../layout/Screen';
import { Row, Stack } from '../../layout/Stack';
import { NeonDivider } from '../../neon/NeonDivider';
import { NeonFrame } from '../../neon/NeonFrame';
import { NeonText } from '../../neon/NeonText';
import { ThemeToggle } from '../../theme/ThemeToggle';
import { Heading } from '../../typography/Heading';
import { Text } from '../../typography/Text';

/** Logotipo, botón de Google, efectos de neón y cambio de tema. */
export function BrandSection() {
  const { showToast } = useToast();
  const announceSignIn = () => showToast({ message: t('showcase.brand.googlePressed') });

  return (
    <Screen
      subtitle={t('showcase.brand.subtitle')}
      testID="showcase-brand"
      title={t('showcase.brand.title')}
    >
      <Columns>
        <Card gap="md" title={t('showcase.brand.logo')}>
          <BrandLogo size="xl" />
          <BrandLogo size="lg" />
          <BrandLogo />
          <BrandLogo size="sm" />
          <Row gap="md" wrap>
            <BrandLogo size="xl" variant="mark" />
            <BrandLogo size="lg" variant="mark" />
            <BrandLogo variant="mark" />
            <BrandLogo size="sm" variant="mark" />
          </Row>
        </Card>

        <Stack gap="md">
          <Card gap="md" title={t('showcase.brand.theme')}>
            <Row gap="md" wrap>
              <ThemeToggle variant="segmented" />
              <ThemeToggle />
            </Row>
            <Text size="sm" tone="muted">
              {t('showcase.brand.themeHelp')}
            </Text>
          </Card>

          <Card gap="md" title={t('showcase.brand.google')}>
            <GoogleButton label={t('auth.signInWithGoogle')} onPress={announceSignIn} />
            <GoogleButton label={t('auth.signInWithGoogle')} loading onPress={announceSignIn} />
          </Card>
        </Stack>
      </Columns>

      <Card gap="lg" title={t('showcase.brand.neon')}>
        <NeonText size="3xl">{t('showcase.brand.neonText')}</NeonText>
        <NeonDivider />
        <Text size="sm" tone="muted">
          {t('showcase.brand.dividerNote')}
        </Text>
        <Columns>
          <NeonFrame>
            <Heading level={3}>{t('showcase.brand.frameTitle')}</Heading>
            <Text tone="muted">{t('showcase.brand.frameBody')}</Text>
          </NeonFrame>
          <NeonFrame animated={false}>
            <Heading level={3}>{t('showcase.brand.frameTitle')}</Heading>
            <Text tone="muted">{t('showcase.brand.frameStatic')}</Text>
          </NeonFrame>
        </Columns>
      </Card>
    </Screen>
  );
}
