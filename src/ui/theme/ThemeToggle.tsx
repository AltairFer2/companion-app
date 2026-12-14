import { t } from '@/core/i18n';

import { IconButton } from '../actions/IconButton';
import type { SegmentedOption } from '../forms/SegmentedControl';
import { SegmentedControl } from '../forms/SegmentedControl';
import type { ThemeName } from './theme.types';
import { useTheme } from './ThemeProvider';

export interface ThemeToggleProps {
  /**
   * `icon` es un botón que alterna el tema, para barras y cabeceras; `segmented`
   * muestra las dos opciones con su nombre, para una pantalla de ajustes.
   */
  variant?: 'icon' | 'segmented';
  testID?: string;
}

const THEME_OPTIONS: readonly SegmentedOption<ThemeName>[] = [
  { value: 'dark', label: t('theme.dark'), icon: 'moon-waning-crescent' },
  { value: 'light', label: t('theme.light'), icon: 'white-balance-sunny' },
];

/** Control para cambiar entre el tema oscuro y el claro. Necesita `ThemeProvider`. */
export function ThemeToggle({ variant = 'icon', testID }: ThemeToggleProps) {
  const { theme, setTheme, toggleTheme } = useTheme();

  if (variant === 'segmented') {
    return (
      <SegmentedControl
        label={t('theme.label')}
        onChange={setTheme}
        options={THEME_OPTIONS}
        testID={testID}
        value={theme}
      />
    );
  }

  // El icono y el nombre dicen a qué tema se va, no en cuál se está.
  const isDark = theme === 'dark';
  return (
    <IconButton
      accessibilityLabel={t(isDark ? 'theme.switchToLight' : 'theme.switchToDark')}
      icon={isDark ? 'white-balance-sunny' : 'moon-waning-crescent'}
      onPress={toggleTheme}
      testID={testID}
      variant="secondary"
    />
  );
}
