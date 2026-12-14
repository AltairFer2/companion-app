import type { ReactNode } from 'react';
import { useEffect } from 'react';

import { errorMessage } from '@/core/api';
import { useSessionStore, useSessionSummary } from '@/core/auth';
import type { ThemeName } from '@/ui';
import { ThemeProvider, useTheme, useToast } from '@/ui';

/** Ids del catálogo de temas de la API (`/catalogs/` → `themes`). */
const THEME_ID: Record<ThemeName, number> = { dark: 1, light: 2 };

function themeOf(themeId: number | undefined): ThemeName | undefined {
  return (Object.keys(THEME_ID) as ThemeName[]).find((theme) => THEME_ID[theme] === themeId);
}

/**
 * Tema de la app ligado a la cuenta: con sesión abierta manda el del perfil,
 * así la persona ve el mismo tema en cualquier equipo. Sin sesión se usa el que
 * recuerda el equipo o, si no hay, el oscuro de fábrica.
 */
export function ProfileThemeProvider({ children }: { children: ReactNode }) {
  const summary = useSessionSummary();
  return <ThemeProvider initialTheme={themeOf(summary?.user.theme_id)}>{children}</ThemeProvider>;
}

/**
 * Guarda en el perfil el tema que la persona elige. Va dentro de
 * `ProfileThemeProvider` y de los avisos, porque si no se pudo guardar lo dice.
 */
export function SaveThemeToProfile() {
  const { theme } = useTheme();
  const summary = useSessionSummary();
  const store = useSessionStore();
  const { showToast } = useToast();
  const savedThemeId = summary?.user.theme_id;

  useEffect(() => {
    // Sin sesión no hay perfil donde guardar; si ya coincide, no hay nada que hacer.
    if (savedThemeId === undefined || THEME_ID[theme] === savedThemeId) {
      return;
    }
    store
      .updateProfile({ theme_id: THEME_ID[theme] })
      .catch((error: unknown) => showToast({ message: errorMessage(error), tone: 'danger' }));
  }, [theme, savedThemeId, store, showToast]);

  return null;
}
