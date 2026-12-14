import { Pressable, View } from 'react-native';

import type { TranslationKey } from '@/core/i18n';
import { t } from '@/core/i18n';

import type { IconName } from '../icons/Icon';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { PRESSABLE_CLASS } from '../internal/interaction';
import type { FieldProps } from './fieldProps';
import { FormField } from './FormField';

export interface IconPickerProps extends FieldProps {
  /** Icono elegido, o `null` si no hay ninguno. */
  value: IconName | null;
  onChange: (icon: IconName) => void;
  /** Iconos que se ofrecen. Por omisión, el conjunto de iconos de perfil. */
  options?: readonly IconName[];
}

type IconLabelKey = Extract<TranslationKey, `iconPicker.${string}`>;

// Conjunto curado para perfiles de personas y de negocios, con el nombre que
// anuncia el lector de pantalla.
const PROFILE_ICON_LABELS: Partial<Record<IconName, IconLabelKey>> = {
  account: 'iconPicker.account',
  'account-tie': 'iconPicker.accountTie',
  storefront: 'iconPicker.storefront',
  'cash-register': 'iconPicker.cashRegister',
  cart: 'iconPicker.cart',
  'package-variant-closed': 'iconPicker.package',
  coffee: 'iconPicker.coffee',
  'silverware-fork-knife': 'iconPicker.food',
  flower: 'iconPicker.flower',
  paw: 'iconPicker.paw',
  'hammer-wrench': 'iconPicker.tools',
  'tshirt-crew': 'iconPicker.clothing',
  'book-open-variant': 'iconPicker.books',
  'rocket-launch': 'iconPicker.rocket',
  star: 'iconPicker.star',
  heart: 'iconPicker.heart',
};

/** Iconos de perfil que el selector ofrece por omisión. */
export const PROFILE_ICONS = Object.keys(PROFILE_ICON_LABELS) as readonly IconName[];

/** Nombre legible de un icono: el del conjunto curado o, si es otro, su nombre técnico sin guiones. */
function iconLabel(icon: IconName): string {
  const labelKey = PROFILE_ICON_LABELS[icon];
  return labelKey ? t(labelKey) : icon.replaceAll('-', ' ');
}

/** Rejilla para elegir un icono, por ejemplo el del perfil cuando no hay foto. */
export function IconPicker({
  label,
  helpText,
  error,
  required,
  disabled = false,
  testID,
  value,
  onChange,
  options = PROFILE_ICONS,
}: IconPickerProps) {
  return (
    <FormField error={error} helpText={helpText} label={label} required={required} testID={testID}>
      <View
        accessibilityLabel={label}
        className={cx('flex-row flex-wrap gap-2', disabled && 'opacity-50')}
        role="radiogroup"
      >
        {options.map((icon) => {
          const isSelected = icon === value;
          return (
            <Pressable
              accessibilityLabel={iconLabel(icon)}
              accessibilityState={{ checked: isSelected, disabled }}
              className={cx(
                'h-touch w-touch items-center justify-center rounded-xl border',
                PRESSABLE_CLASS,
                isSelected
                  ? 'border-neon bg-primary-soft web:shadow-neon-sm'
                  : 'border-border bg-surface hover:border-primary hover:bg-surface-muted active:bg-surface-pressed',
              )}
              disabled={disabled}
              key={icon}
              onPress={() => onChange(icon)}
              role="radio"
            >
              <Icon name={icon} size="lg" tone={isSelected ? 'primary' : 'muted'} />
            </Pressable>
          );
        })}
      </View>
    </FormField>
  );
}
