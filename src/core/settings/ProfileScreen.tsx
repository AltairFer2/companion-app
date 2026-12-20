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
  Stack,
  Text,
  TextField,
  ThemeToggle,
  useToast,
} from '@/ui';

import { BusinessesCard } from './BusinessesCard';
import { profileIcon } from './profileIcon';

/** Límite que ya valida la API; repetirlo aquí avisa antes de enviar. */
const NAME_MAX_LENGTH = 150;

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
 * que ve la app. Todo se guarda en su cuenta y la sigue a cualquier equipo.
 */
export function ProfileScreen() {
  const summary = useSessionSummary();
  const mediaUrl = useMediaUrl();
  const { saving, error, save } = useProfileChanges();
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
          </Card>

          <BusinessesCard />
        </Stack>
      </Columns>
    </Screen>
  );
}
