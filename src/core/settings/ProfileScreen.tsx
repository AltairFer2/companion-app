import { useState } from 'react';

import type { ProfileChanges } from '@/core/api';
import { errorMessage } from '@/core/api';
import { useSessionStore, useSessionSummary } from '@/core/auth';
import { t } from '@/core/i18n';
import { ImageUploadField, useMediaUrl } from '@/core/media';
import {
  Avatar,
  Banner,
  Button,
  Card,
  Columns,
  Cover,
  FormField,
  Heading,
  IconPicker,
  Row,
  Screen,
  SegmentedControl,
  Stack,
  Text,
  TextField,
  ThemeToggle,
  useToast,
} from '@/ui';

import { BusinessesCard } from './BusinessesCard';
import { PrinterCard } from './PrinterCard';
import { profileIcon } from './profileIcon';
import { useSaleMode } from './SaleMode';
import type { SaleMode } from './saleModeStorage.types';

/** Límite que ya valida la API; repetirlo aquí avisa antes de enviar. */
const NAME_MAX_LENGTH = 150;

const SALE_MODES: { value: SaleMode; label: string }[] = [
  { value: 'full', label: t('profile.saleModeFull') },
  { value: 'quick', label: t('profile.saleModeQuick') },
];

/** Guarda cambios del perfil y deja a la vista si se lograron o por qué no. */
function useProfileChanges() {
  const store = useSessionStore();
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save(changes: ProfileChanges) {
    setSaving(true);
    setError(null);
    try {
      await store.updateProfile(changes);
      showToast({ message: t('profile.saved'), tone: 'success' });
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return { saving, error, save };
}

/**
 * Perfil de la persona: su foto o icono, su portada, su nombre y el tema con el
 * que ve la app, que se guardan en su cuenta y la siguen a cualquier equipo. La
 * forma de vender es de este equipo: se recuerda aquí y no viaja con la cuenta.
 */
export function ProfileScreen() {
  const summary = useSessionSummary();
  const mediaUrl = useMediaUrl();
  const { saving, error, save } = useProfileChanges();
  const saleMode = useSaleMode();
  const [name, setName] = useState(summary?.user.name ?? '');

  if (!summary) {
    return null;
  }
  const { user, role, business } = summary;
  const trimmedName = name.trim();
  const nameChanged = trimmedName !== user.name;

  return (
    <Screen subtitle={t('profile.subtitle')} title={t('profile.title')}>
      <Cover height="md" imageUrl={mediaUrl(user.cover_url)}>
        <Row align="center" gap="md">
          <Avatar
            icon={profileIcon(user.icon)}
            imageUrl={mediaUrl(user.photo_url)}
            name={user.name}
            size="xl"
          />
          <Stack gap="xs" grow>
            <Heading level={2} tone="onMedia">
              {user.name}
            </Heading>
            <Text tone="onMedia">
              {t('profile.roleAt', { role: role.name, business: business.name })}
            </Text>
          </Stack>
        </Row>
      </Cover>

      {error ? <Banner message={errorMessage(error)} tone="danger" /> : null}

      <Columns columns={2} gap="lg">
        <Card gap="lg" padding="lg" title={t('profile.image')}>
          <ImageUploadField
            disabled={saving}
            helpText={t('profile.photoHelp')}
            label={t('profile.photo')}
            onChange={(path) => void save({ photo_url: path })}
            shape="circle"
            value={user.photo_url}
          />
          <IconPicker
            disabled={saving}
            helpText={t('profile.iconHelp')}
            label={t('profile.icon')}
            onChange={(icon) => void save({ icon })}
            value={profileIcon(user.icon)}
          />
          <ImageUploadField
            disabled={saving}
            helpText={t('profile.coverHelp')}
            label={t('profile.cover')}
            onChange={(path) => void save({ cover_url: path })}
            shape="wide"
            value={user.cover_url}
          />
        </Card>

        <Stack gap="lg">
          <Card gap="lg" padding="lg" title={t('profile.details')}>
            <TextField
              disabled={saving}
              error={trimmedName === '' ? t('form.required') : undefined}
              label={t('field.name')}
              maxLength={NAME_MAX_LENGTH}
              onChangeText={setName}
              required
              value={name}
            />
            <TextField
              disabled
              helpText={t('profile.emailHelp')}
              label={t('profile.email')}
              onChangeText={() => undefined}
              value={user.email ?? ''}
            />
            <Row justify="end">
              <Button
                disabled={!nameChanged || trimmedName === ''}
                label={t('profile.saveName')}
                loading={saving}
                onPress={() => void save({ name: trimmedName })}
              />
            </Row>
          </Card>

          <Card gap="md" padding="lg" title={t('profile.appearance')}>
            <FormField helpText={t('profile.themeHelp')} label={t('theme.label')}>
              <ThemeToggle variant="segmented" />
            </FormField>
            <FormField helpText={t('profile.saleModeHelp')} label={t('profile.saleMode')}>
              <SegmentedControl
                label={t('profile.saleMode')}
                onChange={saleMode.setMode}
                options={SALE_MODES}
                testID="profile-sale-mode"
                value={saleMode.mode}
              />
            </FormField>
          </Card>

          <PrinterCard />

          <BusinessesCard />
        </Stack>
      </Columns>
    </Screen>
  );
}
