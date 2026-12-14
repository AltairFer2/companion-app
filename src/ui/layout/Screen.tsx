import type { ReactNode } from 'react';
import { useContext } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InsideShellContext } from '../internal/ShellContext';
import { Entrance } from '../motion/Entrance';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';

export interface ScreenProps {
  children: ReactNode;
  /** Título de la pantalla. Se anuncia como encabezado de nivel 1. */
  title?: string;
  subtitle?: string;
  /** Botones de la pantalla, a la derecha del título. */
  actions?: ReactNode;
  /** El contenido se desplaza cuando no cabe. Apágalo si la pantalla trae su propio desplazamiento. */
  scroll?: boolean;
  testID?: string;
}

// El contenido se centra con un ancho máximo para que no se desparrame en monitores anchos.
const CONTENT_CLASS = 'w-full max-w-content gap-4 self-center p-4 expanded:gap-6 expanded:p-8';

/** Contenedor raíz de una pantalla: fondo, márgenes seguros, encabezado y desplazamiento. */
export function Screen({ children, title, subtitle, actions, scroll = true, testID }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const insideShell = useContext(InsideShellContext);
  const safeAreaStyle = insideShell
    ? undefined
    : {
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      };

  const hasHeader = Boolean(title || subtitle || actions);
  const content = (
    <>
      {hasHeader ? (
        <View className="flex-row flex-wrap items-center justify-between gap-3">
          <View className="shrink gap-1">
            {title ? <Heading level={1}>{title}</Heading> : null}
            {subtitle ? <Text tone="muted">{subtitle}</Text> : null}
          </View>
          {actions ? (
            <View className="flex-row flex-wrap items-center gap-2">{actions}</View>
          ) : null}
        </View>
      ) : null}
      {children}
    </>
  );

  return (
    <View className="flex-1 bg-background" style={safeAreaStyle} testID={testID}>
      {/* Cada pantalla entra con un desvanecido corto; el fondo no se mueve. */}
      <Entrance grow>
        {scroll ? (
          <ScrollView
            className="flex-1"
            contentContainerClassName={CONTENT_CLASS}
            keyboardShouldPersistTaps="handled"
          >
            {content}
          </ScrollView>
        ) : (
          <View className={`flex-1 ${CONTENT_CLASS}`}>{content}</View>
        )}
      </Entrance>
    </View>
  );
}
