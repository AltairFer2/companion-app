import { Image, View } from 'react-native';

import { t } from '@/core/i18n';

import { Button } from '../actions/Button';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { Spinner } from '../internal/Spinner';
import { useImageFallback } from '../media/useImageFallback';
import { Text } from '../typography/Text';
import { FormField } from './FormField';
import type { ImageFieldProps, ImageFieldShape } from './ImageField.types';
import { describeFormats, formatBytes } from './imageFile';

interface ImageFieldFrameProps extends Pick<
  ImageFieldProps,
  'label' | 'helpText' | 'error' | 'required' | 'disabled' | 'testID' | 'onRemove' | 'uploading'
> {
  /** Imagen que se muestra: la recién elegida o la actual. */
  previewUrl: string | null;
  shape: ImageFieldShape;
  accept: readonly string[];
  maxBytes: number;
  /** Abre el selector de imágenes de la plataforma. */
  onChoose: () => void;
}

const PREVIEW_CLASS: Record<ImageFieldShape, string> = {
  square: 'h-24 w-24 rounded-xl',
  circle: 'h-24 w-24 rounded-full',
  wide: 'h-32 self-stretch rounded-xl',
};

/**
 * Parte visible del campo de imagen: vista previa, botones y avisos. La
 * comparten la versión de web y la de Android, que solo difieren en cómo abren
 * el selector de imágenes.
 */
export function ImageFieldFrame({
  label,
  helpText,
  error,
  required,
  disabled = false,
  testID,
  previewUrl,
  shape,
  uploading = false,
  accept,
  maxBytes,
  onChoose,
  onRemove,
}: ImageFieldFrameProps) {
  const { showImage, handleError } = useImageFallback(previewUrl);
  const hasImage = showImage && Boolean(previewUrl);
  const isBlocked = disabled || uploading;
  const isWide = shape === 'wide';
  const limitsHint = t('imageField.limits', {
    formats: describeFormats(accept),
    max: formatBytes(maxBytes),
  });

  return (
    <FormField
      error={error}
      helpText={helpText ?? limitsHint}
      label={label}
      required={required}
      testID={testID}
    >
      <View className={cx('gap-3', !isWide && 'flex-row items-center')}>
        <View
          className={cx(
            'items-center justify-center overflow-hidden border bg-surface-muted',
            PREVIEW_CLASS[shape],
            error ? 'border-danger' : 'border-border-strong',
            !hasImage && 'border-dashed',
            disabled && 'opacity-60',
          )}
        >
          {hasImage && previewUrl ? (
            <Image
              accessibilityLabel={t('imageField.preview', { label })}
              accessible
              className="h-full w-full"
              onError={handleError}
              resizeMode="cover"
              role="img"
              source={{ uri: previewUrl }}
            />
          ) : (
            <Icon name="image-plus" size="lg" tone="muted" />
          )}
          {uploading ? (
            <View
              accessibilityLabel={t('imageField.uploading')}
              accessibilityLiveRegion="polite"
              accessible
              className="absolute inset-0 items-center justify-center bg-overlay"
              role="progressbar"
            >
              <Spinner tone="onMedia" />
            </View>
          ) : null}
        </View>

        <View className={cx('items-start gap-2', !isWide && 'shrink')}>
          <View className="flex-row flex-wrap items-center gap-2">
            <Button
              accessibilityLabel={t(hasImage ? 'imageField.changeFor' : 'imageField.chooseFor', {
                label,
              })}
              disabled={isBlocked}
              icon="image-plus"
              label={t(hasImage ? 'imageField.change' : 'imageField.choose')}
              onPress={onChoose}
              size="sm"
              variant="secondary"
            />
            {hasImage && onRemove ? (
              <Button
                accessibilityLabel={t('imageField.removeFor', { label })}
                disabled={isBlocked}
                icon="trash-can-outline"
                label={t('imageField.remove')}
                onPress={onRemove}
                size="sm"
                variant="dangerGhost"
              />
            ) : null}
          </View>
          {uploading ? (
            <Text size="sm" tone="muted">
              {t('imageField.uploading')}
            </Text>
          ) : null}
        </View>
      </View>
    </FormField>
  );
}
