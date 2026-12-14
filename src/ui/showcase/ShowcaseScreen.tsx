import type { ComponentType } from 'react';
import { useState } from 'react';

import { t } from '@/core/i18n';

import { Badge } from '../data/Badge';
import { useBreakpoint } from '../hooks/useBreakpoint';
import type { AppShellEntry } from '../shell/AppShell';
import { AppShell } from '../shell/AppShell';
import { ThemeToggle } from '../theme/ThemeToggle';
import { Text } from '../typography/Text';
import { SAMPLE_PERSON } from './sampleData';
import { ActionsSection } from './sections/ActionsSection';
import { BrandSection } from './sections/BrandSection';
import { DataSection } from './sections/DataSection';
import { EnvironmentSection } from './sections/EnvironmentSection';
import { FeedbackSection } from './sections/FeedbackSection';
import { FormsSection } from './sections/FormsSection';
import { FoundationsSection } from './sections/FoundationsSection';
import { MediaSection } from './sections/MediaSection';

interface ShowcaseSection extends AppShellEntry {
  Component: ComponentType;
}

// La muestra vive en una sola ruta: las secciones se cambian en memoria.
const SHOWCASE_HREF = '/';

const SECTIONS: readonly ShowcaseSection[] = [
  {
    key: 'foundations',
    label: t('showcase.foundations.title'),
    icon: 'format-text',
    href: SHOWCASE_HREF,
    Component: FoundationsSection,
  },
  {
    key: 'brand',
    label: t('showcase.brand.title'),
    icon: 'lightbulb-on-outline',
    href: SHOWCASE_HREF,
    Component: BrandSection,
  },
  {
    key: 'actions',
    label: t('showcase.actions.title'),
    icon: 'gesture-tap-button',
    href: SHOWCASE_HREF,
    Component: ActionsSection,
  },
  {
    key: 'forms',
    label: t('showcase.forms.title'),
    icon: 'form-textbox',
    href: SHOWCASE_HREF,
    Component: FormsSection,
  },
  {
    key: 'media',
    label: t('showcase.media.title'),
    icon: 'image-multiple-outline',
    href: SHOWCASE_HREF,
    Component: MediaSection,
  },
  {
    key: 'data',
    label: t('showcase.data.title'),
    icon: 'table',
    href: SHOWCASE_HREF,
    Component: DataSection,
  },
  {
    key: 'feedback',
    label: t('showcase.feedback.title'),
    icon: 'bell-outline',
    href: SHOWCASE_HREF,
    Component: FeedbackSection,
  },
  {
    key: 'environment',
    label: t('showcase.environment.title'),
    icon: 'cog-outline',
    href: SHOWCASE_HREF,
    Component: EnvironmentSection,
  },
];

/**
 * Muestra de todos los componentes de `src/ui`, armada solo con ellos. Es la
 * pantalla que abre la app mientras no existan las pantallas de negocio.
 */
export function ShowcaseScreen() {
  const breakpoint = useBreakpoint();
  const [activeKey, setActiveKey] = useState(SECTIONS[0].key);
  const activeSection = SECTIONS.find((section) => section.key === activeKey) ?? SECTIONS[0];
  const ActiveComponent = activeSection.Component;

  return (
    <AppShell
      activeKey={activeKey}
      entries={SECTIONS}
      headerActions={
        <>
          <Badge label={t(`showcase.breakpoint.${breakpoint}`)} tone="primary" />
          <ThemeToggle />
        </>
      }
      menuFooter={
        <Text size="sm" tone="muted">
          {t('showcase.menuFooter')}
        </Text>
      }
      onNavigate={(entry) => setActiveKey(entry.key)}
      testID="showcase"
      title={t('app.name')}
      user={SAMPLE_PERSON}
    >
      <ActiveComponent />
    </AppShell>
  );
}
