import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/core/i18n';

import { IconButton } from '../actions/IconButton';
import { Icon } from '../icons/Icon';
import { Text } from '../typography/Text';
import type { NoticeTone } from './toneStyles';
import { NOTICE_ICON, noticeAccessibility } from './toneStyles';

export interface ToastOptions {
  message: string;
  tone?: NoticeTone;
  /** Milisegundos que permanece visible. */
  durationMs?: number;
  /** Dónde aparece: abajo, salvo que ahí tape la acción que la persona toca enseguida. */
  placement?: ToastPlacement;
}

export type ToastPlacement = 'bottom' | 'top';

/** El borde de la pantalla al que se pega el aviso, con su animación de entrada. */
const PLACEMENT_STYLES: Record<ToastPlacement, { area: string; notice: string }> = {
  bottom: { area: 'bottom-0', notice: 'mb-4 web:motion-safe:animate-sheet-up' },
  top: { area: 'top-0', notice: 'mt-4 web:motion-safe:animate-fade-in' },
};

export interface ToastApi {
  /** Muestra un aviso breve. Si ya había uno, lo reemplaza. */
  showToast: (options: ToastOptions) => void;
  hideToast: () => void;
}

export const DEFAULT_TOAST_DURATION_MS = 4000;

const ToastContext = createContext<ToastApi | null>(null);

interface ToastProviderProps {
  children: ReactNode;
}

/**
 * Proveedor de avisos breves. Se monta una vez, en la raíz de la app, y dibuja
 * el aviso sobre el contenido. Las ventanas modales quedan por encima de él.
 */
export function ToastProvider({ children }: ToastProviderProps) {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHideTimer = useCallback(() => {
    if (hideTimer.current !== null) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);

  const hideToast = useCallback(() => {
    clearHideTimer();
    setToast(null);
  }, [clearHideTimer]);

  const showToast = useCallback(
    (options: ToastOptions) => {
      clearHideTimer();
      setToast(options);
      hideTimer.current = setTimeout(hideToast, options.durationMs ?? DEFAULT_TOAST_DURATION_MS);
    },
    [clearHideTimer, hideToast],
  );

  // Al desmontar no debe quedar un temporizador vivo.
  useEffect(() => clearHideTimer, [clearHideTimer]);

  const api = useMemo(() => ({ showToast, hideToast }), [showToast, hideToast]);
  const tone = toast?.tone ?? 'info';
  const placement = toast?.placement ?? 'bottom';

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast ? (
        <View
          className={`absolute inset-x-0 items-center p-4 ${PLACEMENT_STYLES[placement].area}`}
          pointerEvents="box-none"
          // El aviso no se mete bajo la barra del sistema del borde al que se pega.
          style={
            placement === 'top' ? { paddingTop: insets.top } : { paddingBottom: insets.bottom }
          }
          testID="toast-area"
        >
          <View
            {...noticeAccessibility(tone)}
            className={`w-full flex-row items-center gap-3 rounded-xl border border-border-strong bg-surface py-1 pl-4 pr-1 shadow-lg expanded:max-w-modal ${PLACEMENT_STYLES[placement].notice}`}
          >
            <Icon name={NOTICE_ICON[tone]} tone={tone} />
            <View className="flex-1 py-2">
              <Text>{toast.message}</Text>
            </View>
            <IconButton
              accessibilityLabel={t('notice.dismiss')}
              icon="close"
              onPress={hideToast}
              size="sm"
            />
          </View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

/** Acceso a los avisos breves. Solo funciona debajo de `ToastProvider`. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) {
    throw new Error('useToast debe usarse dentro de <ToastProvider>.');
  }
  return api;
}
