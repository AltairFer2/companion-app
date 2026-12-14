import type { IconName } from '@/ui';
import { PROFILE_ICONS } from '@/ui';

/**
 * Icono de perfil guardado en la cuenta, solo si sigue siendo uno de los que
 * ofrece la app. La API guarda un texto: no todo texto es un icono que exista.
 */
export function profileIcon(icon: string | null | undefined): IconName | null {
  return PROFILE_ICONS.find((option) => option === icon) ?? null;
}
