import { View } from 'react-native';

import { t } from '@/core/i18n';

import { Button } from '../actions/Button';
import { IconButton } from '../actions/IconButton';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { Text } from '../typography/Text';
import type { NoticeTone } from './toneStyles';
import { NOTICE_ICON, noticeAccessibility } from './toneStyles';

export interface BannerProps {
  message: string;
  title?: string;
  tone?: NoticeTone;
  /** Texto del botón de acción. Requiere `onAction`. */
  actionLabel?: string;
  onAction?: () => void;
  /** Si se pasa, el aviso muestra un botón para descartarlo. */
  onDismiss?: () => void;
  testID?: string;
}

const TONE_CLASS: Record<NoticeTone, string> = {
  info: 'border-info bg-info-soft',
  success: 'border-success bg-success-soft',
  warning: 'border-warning bg-warning-soft',
  danger: 'border-danger bg-danger-soft',
};

/** Aviso fijo dentro de la pantalla: permanece hasta que cambia su causa o se descarta. */
export function Banner({
  message,
  title,
  tone = 'info',
  actionLabel,
  onAction,
  onDismiss,
  testID,
}: BannerProps) {
  return (
    <View
      {...noticeAccessibility(tone)}
      className={cx('flex-row items-start gap-3 rounded border p-3', TONE_CLASS[tone])}
      testID={testID}
    >
      <View className="py-0.5">
        <Icon name={NOTICE_ICON[tone]} tone={tone} />
      </View>
      <View className="flex-1 items-start gap-1">
        {title ? <Text weight="semibold">{title}</Text> : null}
        <Text>{message}</Text>
        {actionLabel && onAction ? (
          <Button label={actionLabel} onPress={onAction} size="sm" variant="secondary" />
        ) : null}
      </View>
      {onDismiss ? (
        <IconButton
          accessibilityLabel={t('notice.dismiss')}
          icon="close"
          onPress={onDismiss}
          size="sm"
        />
      ) : null}
    </View>
  );
}
