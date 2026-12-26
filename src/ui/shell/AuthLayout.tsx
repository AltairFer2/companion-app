import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandLogo } from '../brand/BrandLogo';
import { BrandMark } from '../brand/BrandMark';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { Entrance } from '../motion/Entrance';
import { NeonDivider } from '../neon/NeonDivider';
import { NeonFrame } from '../neon/NeonFrame';
import { NeonText } from '../neon/NeonText';
import { Text } from '../typography/Text';

export interface AuthHighlight {
  icon: IconName;
  label: string;
}

export interface AuthLayoutProps {
  /** Frase de la marca. En expandido es el letrero de neón del panel de marca. */
  tagline: string;
  /** Ventajas que se listan en el panel de marca. Solo se ven en expandido. */
  highlights?: readonly AuthHighlight[];
  /** Controles de la esquina superior derecha, como el cambio de tema. */
  actions?: ReactNode;
  /** Nota breve bajo la tarjeta. */
  footnote?: string;
  /** Contenido de la tarjeta de acceso: el botón de entrada o un formulario. */
  children: ReactNode;
  testID?: string;
}

/** Lado, en px, del isotipo de neón que ilustra el panel de marca. */
const SIGN_SIZE_PX = 148;

interface AccessCardProps {
  children: ReactNode;
  footnote?: string;
}

function AccessCard({ children, footnote }: AccessCardProps) {
  return (
    <View className="w-full max-w-modal-sm gap-4 self-center">
      <Entrance>
        <NeonFrame gap="lg" padding="lg">
          {children}
        </NeonFrame>
      </Entrance>
      {footnote ? (
        <View className="flex-row items-center justify-center gap-2 px-4">
          <Icon name="shield-lock-outline" size="sm" tone="muted" />
          <View className="shrink">
            <Text size="sm" tone="muted">
              {footnote}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Pantalla de entrada a la app. En expandido son dos paneles: la marca con su
 * letrero de neón a la izquierda y la tarjeta de acceso a la derecha. En
 * compacto es una sola columna, centrada en la pantalla.
 *
 * El logotipo hace de título de la pantalla (encabezado de nivel 1); los
 * títulos de la tarjeta van de nivel 2.
 */
export function AuthLayout({
  tagline,
  highlights = [],
  actions,
  footnote,
  children,
  testID,
}: AuthLayoutProps) {
  const insets = useSafeAreaInsets();
  const isExpanded = useBreakpoint() === 'expanded';
  const keyboardHeight = useKeyboardHeight();
  const safeAreaStyle = {
    paddingTop: insets.top,
    // El registro del negocio tiene campos: con el teclado abierto se desplaza sobre él.
    paddingBottom: insets.bottom + keyboardHeight,
    paddingLeft: insets.left,
    paddingRight: insets.right,
  };
  const corner = actions ? (
    <View className="absolute right-4 top-4 flex-row items-center gap-2">{actions}</View>
  ) : null;

  if (!isExpanded) {
    return (
      <View className="flex-1 bg-background web:bg-neon-haze" style={safeAreaStyle} testID={testID}>
        {/* La esquina es absoluta y no respeta el padding de su contenedor: va
            dentro de este hijo, que ya empieza bajo el margen seguro, como el
            panel derecho en expandido. */}
        <View className="flex-1">
          <ScrollView
            // El margen vertical simétrico deja libre la esquina de los controles
            // sin descentrar el contenido.
            contentContainerClassName="grow justify-center gap-6 px-4 py-20"
            keyboardShouldPersistTaps="handled"
          >
            <View className="items-center gap-3">
              <BrandLogo headingLevel={1} size="lg" />
              <Text align="center" tone="muted">
                {tagline}
              </Text>
            </View>
            <AccessCard footnote={footnote}>{children}</AccessCard>
          </ScrollView>
          {corner}
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 flex-row bg-background" style={safeAreaStyle} testID={testID}>
      <View className="flex-1 border-r border-border bg-surface web:bg-neon-haze">
        <ScrollView contentContainerClassName="grow justify-between gap-10 p-12">
          <BrandLogo headingLevel={1} size="lg" />
          <Entrance kind="slide">
            <View className="gap-8">
              <View
                accessibilityElementsHidden
                aria-hidden
                className="web:motion-safe:animate-neon-breathe"
                importantForAccessibility="no-hide-descendants"
              >
                <BrandMark sizePx={SIGN_SIZE_PX} style="sign" />
              </View>
              <View className="max-w-modal">
                <NeonText size="4xl">{tagline}</NeonText>
              </View>
              {highlights.length > 0 ? (
                <View className="gap-3" role="list">
                  {highlights.map((highlight) => (
                    <View
                      className="flex-row items-center gap-3"
                      key={highlight.label}
                      role="listitem"
                    >
                      <View className="h-10 w-10 items-center justify-center rounded-lg border border-primary/30 bg-primary-soft">
                        <Icon name={highlight.icon} tone="primary" />
                      </View>
                      <View className="shrink">
                        <Text size="lg">{highlight.label}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </Entrance>
          <NeonDivider />
        </ScrollView>
      </View>

      <View className="flex-1">
        <ScrollView
          contentContainerClassName="grow justify-center px-8 py-20"
          keyboardShouldPersistTaps="handled"
        >
          <AccessCard footnote={footnote}>{children}</AccessCard>
        </ScrollView>
        {corner}
      </View>
    </View>
  );
}
