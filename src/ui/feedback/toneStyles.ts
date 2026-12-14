import type { IconName } from '../icons/Icon';

/** Intenciones que puede tener un aviso. */
export type NoticeTone = 'info' | 'success' | 'warning' | 'danger';

export const NOTICE_ICON: Record<NoticeTone, IconName> = {
  info: 'information',
  success: 'check-circle',
  warning: 'alert',
  danger: 'alert-circle',
};

/** Los avisos de problema interrumpen al lector de pantalla; los demás esperan su turno. */
export function noticeAccessibility(tone: NoticeTone) {
  const isUrgent = tone === 'danger' || tone === 'warning';
  return {
    role: isUrgent ? 'alert' : 'status',
    accessibilityLiveRegion: isUrgent ? 'assertive' : 'polite',
  } as const;
}
