import { StatusBar } from 'expo-status-bar';
import { vars } from 'nativewind';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, View } from 'react-native';

import { colorVariables } from './colorVariables';
import type { ThemeName } from './theme.types';
import { DEFAULT_THEME } from './theme.types';
import { themePlatform } from './themePlatform';

export interface ThemeApi {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
  toggleTheme: () => void;
}

export interface ThemeProviderProps {
  children: ReactNode;
  /**
   * Tema con el que arranca; por ejemplo, el del perfil del usuario. Le gana al
   * que recuerda el navegador. Si cambia después (el perfil llegó más tarde),
   * el tema lo adopta.
   */
  initialTheme?: ThemeName;
  /** Avisa cuando la persona cambia el tema, para guardarlo donde corresponda. */
  onThemeChange?: (theme: ThemeName) => void;
}

const ThemeContext = createContext<ThemeApi | null>(null);

// En web las variables de color las pone la hoja de estilos según la clase de
// `<html>`. En Android no hay hoja de estilos: NativeWind las recibe por aquí
// y las hereda todo lo que esté debajo, ventanas modales incluidas.
const NATIVE_COLOR_VARIABLES: Record<ThemeName, ReturnType<typeof vars>> | null =
  Platform.OS === 'web'
    ? null
    : { dark: vars(colorVariables('dark')), light: vars(colorVariables('light')) };

/**
 * Dueño del tema. Se monta una vez, en la raíz de la app y por fuera de todo lo
 * que dibuje algo. El tema de fábrica es el oscuro.
 */
export function ThemeProvider({ children, initialTheme, onThemeChange }: ThemeProviderProps) {
  const [theme, setThemeState] = useState<ThemeName>(
    () => initialTheme ?? themePlatform.readStored() ?? DEFAULT_THEME,
  );
  const [adoptedInitialTheme, setAdoptedInitialTheme] = useState(initialTheme);
  const hasApplied = useRef(false);

  // El tema inicial puede llegar tarde, cuando responde el servidor.
  if (initialTheme !== adoptedInitialTheme) {
    setAdoptedInitialTheme(initialTheme);
    if (initialTheme) {
      setThemeState(initialTheme);
    }
  }

  useLayoutEffect(() => {
    // La primera vez no se anima: es el arranque, no un cambio.
    themePlatform.apply(theme, { animate: hasApplied.current });
    themePlatform.store(theme);
    hasApplied.current = true;
  }, [theme]);

  const setTheme = useCallback(
    (next: ThemeName) => {
      if (next === theme) {
        return;
      }
      setThemeState(next);
      onThemeChange?.(next);
    },
    [theme, onThemeChange],
  );

  const toggleTheme = useCallback(
    () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    [theme, setTheme],
  );

  const api = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);

  return (
    <ThemeContext.Provider value={api}>
      {/* Los iconos de la barra de estado deben contrastar con el fondo del tema. */}
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      <View className="flex-1 bg-background" style={NATIVE_COLOR_VARIABLES?.[theme]}>
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

/** Tema actual y cómo cambiarlo. Solo funciona debajo de `ThemeProvider`. */
export function useTheme(): ThemeApi {
  const api = useContext(ThemeContext);
  if (!api) {
    throw new Error('useTheme debe usarse dentro de <ThemeProvider>.');
  }
  return api;
}

/**
 * Tema actual para los componentes de `src/ui` que necesitan un color en
 * JavaScript. Sin proveedor (una prueba suelta) responde con el de fábrica.
 */
export function useActiveTheme(): ThemeName {
  return useContext(ThemeContext)?.theme ?? DEFAULT_THEME;
}
