import type { ReactNode } from 'react';
import { useContext, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { cx } from '../internal/cx';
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
  /**
   * Panel fijo a la derecha, con su propio desplazamiento; el contenido ocupa
   * todo el ancho que queda. Pásalo solo si cabe (`useFitsAside`).
   */
  aside?: ReactNode;
  asideTestID?: string;
  /** Barra fija al pie, siempre a la vista. */
  footer?: ReactNode;
  testID?: string;
}

const CONTENT_CLASS = 'w-full gap-4 self-center p-4 expanded:gap-6 expanded:p-8';
// El contenido se centra con un ancho máximo para que no se desparrame en monitores anchos.
const CENTERED_CLASS = 'max-w-content';

/** Contenedor raíz de una pantalla: fondo, márgenes seguros, encabezado y desplazamiento. */
export function Screen({
  children,
  title,
  subtitle,
  actions,
  scroll = true,
  aside,
  asideTestID,
  footer,
  testID,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const insideShell = useContext(InsideShellContext);
  const keyboardHeight = useKeyboardHeight();
  const [footerHeight, setFooterHeight] = useState(0);
  // La barra del pie se queda en su lugar, bajo el teclado: el contenido solo cede
  // lo que el teclado le tapa. Subirla dejaría sin espacio a una tableta acostada.
  const coveredHeight = Math.max(keyboardHeight - (footer ? footerHeight : 0), 0);
  const safeAreaStyle = insideShell
    ? undefined
    : {
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      };

  const contentClass = cx(CONTENT_CLASS, !aside && CENTERED_CLASS);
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
        <View className="flex-1 flex-row" style={{ paddingBottom: coveredHeight }}>
          <View className="min-w-0 flex-1">
            {scroll ? (
              <ScrollView
                className="flex-1"
                contentContainerClassName={contentClass}
                keyboardShouldPersistTaps="handled"
              >
                {content}
              </ScrollView>
            ) : (
              <View className={cx('flex-1', contentClass)}>{content}</View>
            )}
          </View>
          {aside ? (
            <View
              className="w-aside border-l border-border bg-surface"
              role="complementary"
              testID={asideTestID}
            >
              {aside}
            </View>
          ) : null}
        </View>
        {footer ? (
          <View
            className="border-t border-border bg-surface p-3"
            onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          >
            {footer}
          </View>
        ) : null}
      </Entrance>
    </View>
  );
}
