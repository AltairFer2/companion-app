import type { ReactNode } from 'react';
import { Modal as NativeModal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/core/i18n';

import { IconButton } from '../actions/IconButton';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { cx } from '../internal/cx';
import { Heading } from '../typography/Heading';

export type ModalSize = 'sm' | 'md' | 'lg';

export interface ModalProps {
  visible: boolean;
  title: string;
  children: ReactNode;
  /**
   * Cierra la ventana: botón de cerrar, toque fuera y botón «atrás» de Android.
   * Si no se pasa, la ventana solo se cierra con los botones de su pie.
   */
  onClose?: () => void;
  /** Botones de la ventana. Quedan fijos abajo mientras el contenido se desplaza. */
  footer?: ReactNode;
  size?: ModalSize;
  testID?: string;
}

const SIZE_CLASS: Record<ModalSize, string> = {
  sm: 'expanded:max-w-modal-sm',
  md: 'expanded:max-w-modal',
  lg: 'expanded:max-w-modal-lg',
};

/**
 * Ventana modal. En compacto sube desde abajo a todo el ancho; en expandido
 * queda centrada con un ancho máximo.
 */
export function Modal({
  visible,
  title,
  children,
  onClose,
  footer,
  size = 'md',
  testID,
}: ModalProps) {
  const insets = useSafeAreaInsets();
  const centered = useBreakpoint() === 'expanded';

  return (
    <NativeModal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      testID={testID}
      transparent
      visible={visible}
    >
      <View
        className="flex-1 justify-end bg-overlay expanded:items-center expanded:justify-center expanded:p-6 web:backdrop-blur-sm"
        style={{ paddingTop: insets.top }}
      >
        <Pressable
          accessibilityElementsHidden
          aria-hidden
          className="absolute inset-0"
          disabled={!onClose}
          importantForAccessibility="no"
          onPress={onClose}
          tabIndex={-1}
        />
        <View
          accessibilityViewIsModal
          className={cx(
            'max-h-panel w-full rounded-t-2xl border border-border bg-surface shadow-lg expanded:rounded-2xl',
            // En teléfono sube desde abajo; en escritorio crece desde el centro.
            'web:motion-safe:animate-sheet-up expanded:web:motion-safe:animate-pop',
            SIZE_CLASS[size],
          )}
          // Pegada abajo llega al borde de la pantalla y reserva por dentro la barra
          // de navegación del sistema. Centrada no la toca: la esquiva por fuera,
          // porque reservarla por dentro dejaba una franja vacía bajo el pie.
          style={centered ? { marginBottom: insets.bottom } : { paddingBottom: insets.bottom }}
        >
          <View className="min-h-touch-lg flex-row items-center justify-between gap-2 border-b border-border py-1 pl-4 pr-2">
            <View className="shrink">
              <Heading level={2}>{title}</Heading>
            </View>
            {onClose ? (
              <IconButton accessibilityLabel={t('common.close')} icon="close" onPress={onClose} />
            ) : null}
          </View>
          <ScrollView contentContainerClassName="gap-4 p-4" keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? (
            <View className="flex-row flex-wrap items-center justify-end gap-2 border-t border-border p-4">
              {footer}
            </View>
          ) : null}
        </View>
      </View>
    </NativeModal>
  );
}
