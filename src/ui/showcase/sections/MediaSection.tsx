import { useState } from 'react';

import { t } from '@/core/i18n';

import { ActionCard } from '../../data/ActionCard';
import { useToast } from '../../feedback/Toast';
import { IconPicker } from '../../forms/IconPicker';
import { ImageField } from '../../forms/ImageField';
import type { PickedImage } from '../../forms/imageFile';
import { SegmentedControl } from '../../forms/SegmentedControl';
import type { IconName } from '../../icons/Icon';
import { Card } from '../../layout/Card';
import { Columns } from '../../layout/Columns';
import { Screen } from '../../layout/Screen';
import { Row, Stack } from '../../layout/Stack';
import type { TabItem } from '../../layout/Tabs';
import { Tabs } from '../../layout/Tabs';
import { Avatar } from '../../media/Avatar';
import { Cover } from '../../media/Cover';
import { Thumbnail } from '../../media/Thumbnail';
import { Heading } from '../../typography/Heading';
import { Text } from '../../typography/Text';
import { SAMPLE_BUSINESS_NAME, SAMPLE_PERSON } from '../sampleData';

type SettingsTab = 'profile' | 'business' | 'appearance';
type ListView = 'list' | 'grid';

const SETTINGS_TABS: readonly TabItem<SettingsTab>[] = [
  { key: 'profile', label: t('showcase.media.tabProfile'), icon: 'account-circle-outline' },
  { key: 'business', label: t('showcase.media.tabBusiness'), icon: 'storefront-outline' },
  { key: 'appearance', label: t('showcase.media.tabAppearance'), icon: 'palette-outline' },
];

const LIST_VIEWS = [
  { value: 'list', label: t('showcase.media.viewList'), icon: 'format-list-bulleted' },
  { value: 'grid', label: t('showcase.media.viewGrid'), icon: 'view-grid-outline' },
] as const;

/**
 * Imágenes de perfil, miniaturas, portadas y los campos para elegirlas. Lo que
 * se elige en los campos se refleja arriba; nada sale del equipo.
 */
export function MediaSection() {
  const { showToast } = useToast();
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [profileIcon, setProfileIcon] = useState<IconName | null>('storefront');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile');
  const [listView, setListView] = useState<ListView>('list');

  const pickInto = (setUrl: (url: string) => void) => (image: PickedImage) => {
    setUrl(image.uri);
    showToast({ message: t('showcase.media.picked', { name: image.name }), tone: 'success' });
  };
  const activeTabLabel = SETTINGS_TABS.find((tab) => tab.key === settingsTab)?.label ?? '';

  return (
    <Screen
      subtitle={t('showcase.media.subtitle')}
      testID="showcase-media"
      title={t('showcase.media.title')}
    >
      <Card gap="md" title={t('showcase.media.cover')}>
        <Cover imageUrl={coverUrl}>
          <Row gap="md">
            <Avatar icon={profileIcon} imageUrl={photoUrl} name={SAMPLE_PERSON.name} size="lg" />
            <Stack>
              <Heading level={3} tone="onMedia">
                {SAMPLE_BUSINESS_NAME}
              </Heading>
              <Text tone="onMedia">{SAMPLE_PERSON.name}</Text>
            </Stack>
          </Row>
        </Cover>
      </Card>

      <Card gap="md" title={t('showcase.media.avatars')}>
        <Row gap="md" wrap>
          <Avatar imageUrl={photoUrl} name={SAMPLE_PERSON.name} size="xl" />
          <Avatar name={SAMPLE_PERSON.name} size="lg" />
          <Avatar icon={profileIcon} name={SAMPLE_PERSON.name} />
          <Avatar name={SAMPLE_PERSON.name} size="sm" />
        </Row>
        <Row gap="md" wrap>
          <Thumbnail
            accessibilityLabel={SAMPLE_BUSINESS_NAME}
            fallbackIcon="storefront-outline"
            imageUrl={logoUrl}
            size="lg"
          />
          <Thumbnail accessibilityLabel={SAMPLE_BUSINESS_NAME} imageUrl={logoUrl} />
          <Thumbnail
            accessibilityLabel={SAMPLE_BUSINESS_NAME}
            fallbackIcon="package-variant-closed"
            size="sm"
          />
        </Row>
      </Card>

      <Card gap="lg" title={t('showcase.media.pickers')}>
        <Columns>
          <ImageField
            label={t('showcase.media.imagePhoto')}
            onPick={pickInto(setPhotoUrl)}
            onRemove={() => setPhotoUrl(null)}
            shape="circle"
            value={photoUrl}
          />
          <ImageField
            label={t('showcase.media.imageLogo')}
            onPick={pickInto(setLogoUrl)}
            onRemove={() => setLogoUrl(null)}
            value={logoUrl}
          />
        </Columns>
        <ImageField
          label={t('showcase.media.imageCover')}
          onPick={pickInto(setCoverUrl)}
          onRemove={() => setCoverUrl(null)}
          shape="wide"
          value={coverUrl}
        />
        <IconPicker
          helpText={t('showcase.media.iconHelp')}
          label={t('showcase.media.iconLabel')}
          onChange={setProfileIcon}
          value={profileIcon}
        />
      </Card>

      <Card gap="md" title={t('showcase.media.tabs')}>
        <Tabs
          activeKey={settingsTab}
          label={t('showcase.media.tabsLabel')}
          onChange={setSettingsTab}
          tabs={SETTINGS_TABS}
        />
        <Text tone="muted">{t('showcase.media.tabContent', { section: activeTabLabel })}</Text>
        <SegmentedControl
          label={t('showcase.media.viewLabel')}
          onChange={setListView}
          options={LIST_VIEWS}
          value={listView}
        />
        <ActionCard
          description={t('showcase.media.actionCardDescription')}
          icon="cash-register"
          onPress={() => showToast({ message: t('showcase.media.actionCardPressed') })}
          title={t('showcase.media.actionCardTitle')}
        />
      </Card>
    </Screen>
  );
}
