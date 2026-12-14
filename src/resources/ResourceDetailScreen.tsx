import { useRouter } from 'expo-router';
import { useState } from 'react';

import { errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import { usePermissions } from '@/core/permissions';
import {
  Button,
  Card,
  ConfirmDialog,
  Divider,
  ErrorState,
  LoadingState,
  Row,
  Screen,
  Stack,
  Text,
  Thumbnail,
  useToast,
} from '@/ui';

import { useDeactivateResource, useFieldOptions, useResourceRow } from './data';
import type {
  FieldConfig,
  ImageFieldConfig,
  MultiSelectFieldConfig,
  ResourceConfig,
  ResourceRow,
  RowsFieldConfig,
  SelectFieldConfig,
  SimpleFieldConfig,
} from './types';

function plainValue(field: SimpleFieldConfig, value: unknown): string {
  if (field.type === 'switch') {
    return value === true ? t('common.yes') : t('common.no');
  }
  if (value === null || value === undefined || value === '') {
    return t('common.emptyValue');
  }
  if (field.type === 'integer' || field.type === 'decimal') {
    return `${field.prefix ?? ''}${String(value)}${field.suffix ? ` ${field.suffix}` : ''}`;
  }
  return String(value);
}

interface ValueProps<Config extends FieldConfig> {
  field: Config;
  value: unknown;
}

function Labeled({ label, children }: { label: string; children: string }) {
  return (
    <Stack gap="xs">
      <Text size="sm" tone="muted">
        {label}
      </Text>
      <Text>{children}</Text>
    </Stack>
  );
}

function OptionValueText({ field, value }: ValueProps<SelectFieldConfig | MultiSelectFieldConfig>) {
  const { options } = useFieldOptions(field.options);
  const selected = Array.isArray(value) ? value : [value];
  const labels = options
    .filter((option) => selected.includes(option.value))
    .map((option) => option.label);
  return <Labeled label={field.label}>{labels.join(', ') || t('common.emptyValue')}</Labeled>;
}

function SimpleValue({ field, value }: ValueProps<SimpleFieldConfig>) {
  if (field.type === 'select') {
    return <OptionValueText field={field} value={value} />;
  }
  return <Labeled label={field.label}>{plainValue(field, value)}</Labeled>;
}

function ImageValue({ field, value }: ValueProps<ImageFieldConfig>) {
  const mediaUrl = useMediaUrl();
  return (
    <Stack gap="xs">
      <Text size="sm" tone="muted">
        {field.label}
      </Text>
      <Thumbnail
        accessibilityLabel={field.label}
        imageUrl={mediaUrl(typeof value === 'string' ? value : null)}
        size="lg"
      />
    </Stack>
  );
}

function FieldValue({ field, value }: ValueProps<FieldConfig>) {
  switch (field.type) {
    case 'rows':
      return <RowsValue field={field} value={value} />;
    case 'multiselect':
      return <OptionValueText field={field} value={value} />;
    case 'image':
      return <ImageValue field={field} value={value} />;
    default:
      return <SimpleValue field={field} value={value} />;
  }
}

function RowsValue({ field, value }: ValueProps<RowsFieldConfig>) {
  const rows = Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
  return (
    <Stack gap="sm">
      <Text size="sm" tone="muted">
        {field.label}
      </Text>
      {rows.map((row, index) => (
        <Card gap="sm" key={typeof row.id === 'string' ? row.id : index} padding="md">
          <Row gap="lg" wrap>
            {field.fields.map((child) => (
              <SimpleValue field={child} key={child.name} value={row[child.name]} />
            ))}
          </Row>
        </Card>
      ))}
    </Stack>
  );
}

export interface ResourceDetailScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** Ruta de la lista en la app: `/catalog/products`. */
  basePath: string;
  id: string;
}

/** Detalle de solo lectura de cualquier recurso, con sus acciones según permisos. */
export function ResourceDetailScreen<Row extends ResourceRow>({
  config,
  basePath,
  id,
}: ResourceDetailScreenProps<Row>) {
  const router = useRouter();
  const can = usePermissions();
  const { showToast } = useToast();
  const row = useResourceRow(config, id);
  const deactivate = useDeactivateResource(config);
  const [confirming, setConfirming] = useState(false);

  if (row.isPending) {
    return (
      <Screen title={config.title}>
        <LoadingState />
      </Screen>
    );
  }
  if (row.isError) {
    return (
      <Screen title={config.title}>
        <ErrorState message={errorMessage(row.error)} onRetry={() => void row.refetch()} />
      </Screen>
    );
  }

  const data = row.data;
  const values = data as Record<string, unknown>;
  const name = config.describe(data);
  const { update, deactivate: deactivatePermission } = config.permissions;
  const canUpdate = update !== undefined && can(update);
  const canDeactivate = deactivatePermission !== undefined && can(deactivatePermission);

  function confirmDeactivation() {
    deactivate.mutate(id, {
      onSuccess: () => {
        showToast({ message: t('resource.deactivated', { name }), tone: 'success' });
        router.replace(basePath);
      },
      onError: (error) => showToast({ message: errorMessage(error), tone: 'danger' }),
      onSettled: () => setConfirming(false),
    });
  }

  return (
    <Screen
      actions={
        <Row gap="sm">
          {canDeactivate ? (
            <Button
              icon="archive-arrow-down-outline"
              label={t('resource.deactivate')}
              onPress={() => setConfirming(true)}
              variant="danger"
            />
          ) : null}
          {canUpdate ? (
            <Button
              icon="pencil-outline"
              label={t('resource.editAction')}
              onPress={() => router.push(`${basePath}/${id}/edit`)}
            />
          ) : null}
        </Row>
      }
      subtitle={config.title}
      title={name}
    >
      <Card gap="md" padding="lg">
        {config.fields.map((field, index) => (
          <Stack gap="md" key={field.name}>
            {index > 0 ? <Divider /> : null}
            <FieldValue field={field} value={values[field.name]} />
          </Stack>
        ))}
      </Card>
      <Row>
        <Button
          icon="arrow-left"
          label={t('resource.backToList', { title: config.title.toLowerCase() })}
          onPress={() => router.replace(basePath)}
          variant="ghost"
        />
      </Row>
      <ConfirmDialog
        confirmLabel={t('resource.deactivate')}
        loading={deactivate.isPending}
        message={t('resource.deactivateMessage')}
        onCancel={() => setConfirming(false)}
        onConfirm={confirmDeactivation}
        title={t('resource.deactivateTitle', { name })}
        tone="danger"
        visible={confirming}
      />
    </Screen>
  );
}
