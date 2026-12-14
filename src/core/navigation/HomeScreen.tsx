import { useRouter } from 'expo-router';

import { useSessionSummary } from '@/core/auth';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import { usePermissions } from '@/core/permissions';
import { profileIcon } from '@/core/settings';
import { modules } from '@/modules';
import {
  ActionCard,
  Avatar,
  Columns,
  Cover,
  EmptyState,
  Entrance,
  Heading,
  Row,
  Screen,
  Stack,
  Text,
} from '@/ui';

import { buildMenu, HOME_ENTRY_KEY } from './menu';

/** Tarjetas por fila en pantallas grandes. */
const CARDS_PER_ROW = 3;
/** Icono de un acceso directo cuyo recurso no declara el suyo. */
const DEFAULT_SHORTCUT_ICON = 'arrow-right-circle-outline';

function inRows<Item>(items: readonly Item[], size: number): Item[][] {
  const rows: Item[][] = [];
  for (let start = 0; start < items.length; start += size) {
    rows.push(items.slice(start, start + size));
  }
  return rows;
}

/**
 * Pantalla de inicio: la portada de la persona con su saludo y accesos
 * directos a lo que la sesión puede ver.
 */
export function HomeScreen() {
  const router = useRouter();
  const summary = useSessionSummary();
  const can = usePermissions();
  const mediaUrl = useMediaUrl();
  const shortcuts = buildMenu(modules, can).filter((entry) => entry.key !== HOME_ENTRY_KEY);

  return (
    <Screen>
      <Cover imageUrl={mediaUrl(summary?.user.cover_url)}>
        <Row gap="md">
          {summary ? (
            <Avatar
              icon={profileIcon(summary.user.icon)}
              imageUrl={mediaUrl(summary.user.photo_url)}
              name={summary.user.name}
              size="lg"
            />
          ) : null}
          <Stack grow>
            <Heading level={1} tone="onMedia">
              {summary ? t('home.greeting', { name: summary.user.name }) : t('app.name')}
            </Heading>
            {summary ? (
              <Text tone="onMedia">{t('home.subtitle', { business: summary.business.name })}</Text>
            ) : null}
          </Stack>
        </Row>
      </Cover>
      {shortcuts.length === 0 ? (
        <EmptyState
          description={t('home.noAccessDescription')}
          icon="lock-outline"
          title={t('home.noAccessTitle')}
        />
      ) : (
        <Stack gap="md">
          <Stack>
            <Heading level={2}>{t('home.shortcuts')}</Heading>
            <Text tone="muted">{t('home.shortcutsHint')}</Text>
          </Stack>
          {inRows(shortcuts, CARDS_PER_ROW).map((row, rowIndex) => (
            <Columns columns={CARDS_PER_ROW} gap="md" key={row[0]?.key}>
              {row.map((entry, columnIndex) => (
                // Las tarjetas entran en cascada, de izquierda a derecha y de arriba abajo.
                <Entrance key={entry.key} order={rowIndex * CARDS_PER_ROW + columnIndex}>
                  <ActionCard
                    icon={entry.icon ?? DEFAULT_SHORTCUT_ICON}
                    onPress={() => router.push(entry.href)}
                    title={entry.label}
                  />
                </Entrance>
              ))}
            </Columns>
          ))}
        </Stack>
      )}
    </Screen>
  );
}
