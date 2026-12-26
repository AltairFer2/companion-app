const { platformSelect } = require('nativewind/theme');
const plugin = require('tailwindcss/plugin');

const breakpoints = require('./src/ui/theme/breakpoints.json');
const tiles = require('./src/ui/theme/tiles.json');
const { colorVariables } = require('./src/ui/theme/colorVariables');

/**
 * Color que sale de una variable del tema. Los canales van sueltos para que
 * Tailwind pueda aplicar opacidades (`bg-primary/20`).
 */
const themed = (token) => `rgb(var(--color-${token}) / <alpha-value>)`;

/** Opacidad fija del velo que oscurece la pantalla detrás de una ventana modal. */
const OVERLAY_OPACITY = 0.72;

/**
 * Variables de los dos temas. El oscuro es el de `:root`, así que es el que se
 * ve aunque nadie haya elegido nada; el claro se activa con la clase `light`
 * en `<html>` (la pone `ThemeProvider`, y antes del primer pintado el guion de
 * `public/index.html`). En Android no hay `<html>`: `ThemeProvider` entrega
 * estas mismas variables con `vars()` de NativeWind.
 */
const themeVariables = plugin(({ addBase }) => {
  addBase({
    ':root': colorVariables('dark'),
    ':root.light': colorVariables('light'),
  });
});

/** Resplandor de un texto de neón. Solo para web (`web:text-glow`). */
const textGlow = plugin(({ addUtilities }) => {
  addUtilities({
    '.text-glow': {
      'text-shadow':
        '0 0 10px rgb(var(--color-neon-glow) / 0.85), 0 0 28px rgb(var(--color-neon-glow) / 0.45)',
    },
  });
});

/**
 * Tema único de Companion Mitsu. Aquí, y solo aquí, se definen colores,
 * espaciados, tipografías y animaciones. Los valores de cada color están en
 * `src/ui/theme/palette.json`, con su versión oscura y su versión clara. Las
 * clases se escriben únicamente en `src/ui` (por eso `content` no mira ninguna
 * otra carpeta).
 *
 * Todas las medidas van en px: NativeWind convierte `rem` a 14 px en Android y
 * el navegador usa 16 px, así que con `rem` la misma clase mediría distinto.
 *
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  content: ['./src/ui/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  // El tema lo deciden las variables de color, no la variante `dark:`. Aun
  // así hace falta `class`: con el valor por omisión (`media`) NativeWind
  // lanza un error en web al arrancar en modo desarrollo.
  darkMode: 'class',
  theme: {
    // Un solo punto de quiebre: por debajo es «compacto» (teléfono) y desde
    // aquí es «expandido» (tableta y escritorio). `useBreakpoint()` lee el
    // mismo archivo.
    screens: {
      expanded: `${breakpoints.expanded}px`,
    },
    // Paleta semántica. Cada intención trae: DEFAULT (fondo sólido o texto
    // sobre una superficie), strong (estado presionado y texto sobre el fondo
    // suave) y soft (fondo suave). Los contrastes de los dos temas se
    // comprueban en `src/ui/theme/theme.test.ts`.
    colors: {
      transparent: 'transparent',
      // Fijos en los dos temas: texto e iconos sobre fotos y portadas.
      white: '#FFFFFF',
      black: '#000000',
      // Colores de la marca. No cambian con el tema: el isotipo y las portadas
      // se ven igual en los dos.
      brand: { DEFAULT: '#8B3DFF', deep: '#2E1065' },
      // Fondos de los mosaicos sin foto (productos). Fijos en los dos temas y
      // oscuros para que el texto blanco se lea; se comprueba en `Tile.test.tsx`.
      tile: tiles,
      primary: {
        DEFAULT: themed('primary'),
        strong: themed('primary-strong'),
        soft: themed('primary-soft'),
      },
      danger: {
        DEFAULT: themed('danger'),
        strong: themed('danger-strong'),
        soft: themed('danger-soft'),
      },
      success: {
        DEFAULT: themed('success'),
        strong: themed('success-strong'),
        soft: themed('success-soft'),
      },
      warning: {
        DEFAULT: themed('warning'),
        strong: themed('warning-strong'),
        soft: themed('warning-soft'),
      },
      info: {
        DEFAULT: themed('info'),
        strong: themed('info-strong'),
        soft: themed('info-soft'),
      },
      // Fondo general de la app, por detrás de tarjetas y paneles.
      background: themed('background'),
      surface: {
        DEFAULT: themed('surface'),
        muted: themed('surface-muted'),
        pressed: themed('surface-pressed'),
      },
      // `strong` delimita controles (cumple 3:1 sobre la superficie); DEFAULT es decorativo.
      border: { DEFAULT: themed('border'), strong: themed('border-strong') },
      text: {
        DEFAULT: themed('text'),
        muted: themed('text-muted'),
        inverse: themed('text-inverse'),
      },
      // El tubo de neón: su color, la luz que lo recorre y el resplandor que deja.
      neon: {
        DEFAULT: themed('neon'),
        highlight: themed('neon-highlight'),
        glow: themed('neon-glow'),
      },
      overlay: `rgb(var(--color-overlay) / ${OVERLAY_OPACITY})`,
      // Colores que los lineamientos de marca de Google fijan para su botón.
      google: {
        surface: themed('google-surface'),
        border: themed('google-border'),
        text: themed('google-text'),
      },
    },
    spacing: {
      0: '0px',
      px: '1px',
      0.5: '2px',
      1: '4px',
      1.5: '6px',
      2: '8px',
      3: '12px',
      4: '16px',
      5: '20px',
      6: '24px',
      7: '28px',
      8: '32px',
      9: '36px',
      10: '40px',
      12: '48px',
      14: '56px',
      16: '64px',
      20: '80px',
      24: '96px',
      32: '128px',
      36: '144px',
      40: '160px',
      // Objetivos táctiles mínimos para uso en mostrador.
      'touch-sm': '40px',
      touch: '48px',
      'touch-lg': '56px',
      sidebar: '264px',
      // Panel lateral de una pantalla, como el carrito junto al catálogo.
      aside: '380px',
      // Alto del recuadro de la cámara del lector de códigos. Cabe también en
      // una tableta acostada, que es ancha pero baja.
      camera: '240px',
      // Recuadro para escribir textos largos, de unos nueve renglones.
      'long-text': '224px',
    },
    maxWidth: {
      none: 'none',
      full: '100%',
      'modal-sm': '400px',
      modal: '560px',
      'modal-lg': '800px',
      // Ancho cómodo de lectura para el contenido de una pantalla en monitores grandes.
      content: '1200px',
      // El cajón del menú nunca tapa toda la pantalla del teléfono.
      drawer: '85%',
    },
    maxHeight: {
      full: '100%',
      panel: '90%',
      list: '320px',
    },
    borderRadius: {
      none: '0px',
      sm: '4px',
      DEFAULT: '8px',
      lg: '12px',
      xl: '16px',
      '2xl': '24px',
      full: '9999px',
    },
    borderWidth: {
      0: '0px',
      DEFAULT: '1px',
      2: '2px',
    },
    fontSize: {
      xs: ['12px', { lineHeight: '16px' }],
      sm: ['14px', { lineHeight: '20px' }],
      base: ['16px', { lineHeight: '24px' }],
      lg: ['18px', { lineHeight: '28px' }],
      xl: ['20px', { lineHeight: '28px' }],
      '2xl': ['24px', { lineHeight: '32px' }],
      '3xl': ['30px', { lineHeight: '36px' }],
      '4xl': ['40px', { lineHeight: '44px' }],
    },
    fontWeight: {
      normal: '400',
      medium: '500',
      semibold: '600',
      bold: '700',
    },
    // En px por la misma razón que el resto: `em` no mide igual en Android.
    letterSpacing: {
      tight: '-0.4px',
      normal: '0px',
      wide: '0.4px',
      widest: '1.6px',
    },
    extend: {
      // Tipografía del sistema en cada plataforma. Va en `extend` porque el
      // preset de NativeWind define ahí su propia `sans` y, de otro modo, la
      // suya le gana a esta en Android.
      fontFamily: {
        sans: platformSelect({
          android: 'sans-serif',
          default:
            'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        }),
      },
      // Resplandores de neón. Solo para web (`web:shadow-neon`): en Android el
      // resplandor lo dibujan los componentes de `src/ui/neon`.
      boxShadow: {
        'neon-sm': '0 0 10px rgb(var(--color-neon-glow) / 0.45)',
        neon: '0 0 14px rgb(var(--color-neon-glow) / 0.55), 0 0 40px rgb(var(--color-neon-glow) / 0.25)',
        'neon-lg':
          '0 0 18px rgb(var(--color-neon-glow) / 0.65), 0 0 64px rgb(var(--color-neon-glow) / 0.35)',
        // Anillo que marca el campo de formulario que tiene el foco.
        focus: '0 0 0 3px rgb(var(--color-primary) / 0.3)',
        // Luz hacia dentro del tubo, para que el borde no se vea plano.
        'neon-tube':
          '0 0 12px rgb(var(--color-neon-glow) / 0.55), 0 0 36px rgb(var(--color-neon-glow) / 0.25), inset 0 0 10px rgb(var(--color-neon-glow) / 0.25)',
      },
      // Degradados. Solo para web (`web:bg-...`): cada componente trae un
      // color liso de respaldo para Android.
      backgroundImage: {
        // La luz que recorre el borde de `NeonFrame`: un destello con su estela.
        'neon-orbit':
          'conic-gradient(from 0deg, transparent 0deg, transparent 230deg, rgb(var(--color-neon) / 0.85) 310deg, rgb(var(--color-neon-highlight)) 352deg, transparent 360deg)',
        // La luz que recorre `NeonDivider`.
        'neon-sweep':
          'linear-gradient(90deg, transparent, rgb(var(--color-neon-highlight)) 50%, transparent)',
        // Bruma de neón del panel de marca del inicio de sesión.
        'neon-haze':
          'radial-gradient(55% 45% at 22% 18%, rgb(var(--color-neon) / 0.32) 0%, transparent 70%), radial-gradient(50% 45% at 84% 86%, rgb(var(--color-primary) / 0.22) 0%, transparent 72%)',
        // Portada sin imagen: morado de la marca sobre fondo oscuro, igual en los dos temas.
        'brand-cover':
          'radial-gradient(80% 150% at 8% 0%, #A855F7 0%, transparent 58%), radial-gradient(70% 130% at 96% 100%, #6D28D9 0%, transparent 62%), linear-gradient(135deg, #2E1065 0%, #0D0D14 100%)',
        // Fondo del isotipo.
        'brand-tile': 'linear-gradient(135deg, #B26BFF 0%, #7C3AED 55%, #5B21B6 100%)',
        // Oscurece la parte baja de una foto para que el texto encima se lea.
        'media-scrim': 'linear-gradient(180deg, rgb(0 0 0 / 0) 30%, rgb(0 0 0 / 0.72) 100%)',
      },
      // Animaciones. Solo para web y siempre con `web:motion-safe:animate-...`:
      // en Android las clases `animate-*` de NativeWind siguen corriendo al
      // desmontar el componente (ver docs/dependencias.md), así que allá las
      // animaciones se hacen con Reanimated.
      keyframes: {
        enter: { from: { opacity: '0', transform: 'translateY(10px)' } },
        pop: { from: { opacity: '0', transform: 'scale(0.96)' } },
        'slide-in': { from: { opacity: '0', transform: 'translateX(-20px)' } },
        'sheet-up': { from: { opacity: '0', transform: 'translateY(28px)' } },
        'fade-in': { from: { opacity: '0' } },
        'neon-orbit': {
          from: { transform: 'translate(-50%, -50%) rotate(0deg)' },
          to: { transform: 'translate(-50%, -50%) rotate(360deg)' },
        },
        'neon-sweep': {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(500%)' },
        },
        'neon-breathe': {
          '0%, 100%': { opacity: '0.72' },
          '50%': { opacity: '1' },
        },
      },
      animation: {
        enter: 'enter 220ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards',
        pop: 'pop 180ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards',
        'slide-in': 'slide-in 200ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards',
        'sheet-up': 'sheet-up 220ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards',
        'fade-in': 'fade-in 180ms ease-out backwards',
        'neon-orbit': 'neon-orbit 5s linear infinite',
        'neon-sweep': 'neon-sweep 3.2s cubic-bezier(0.45, 0, 0.55, 1) infinite',
        'neon-breathe': 'neon-breathe 3.6s ease-in-out infinite',
      },
    },
  },
  plugins: [themeVariables, textGlow],
};
