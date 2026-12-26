import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useState } from 'react';

import { errorMessage } from '@/core/api';
import { formatDecimal } from '@/core/format';
import { t } from '@/core/i18n';
import { useMediaUrl } from '@/core/media';
import { usePermissions } from '@/core/permissions';
import type { IconName } from '@/ui';
import {
  Banner,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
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

import { useColumnRenderer, useTableColumns } from './columns';
import {
  useActionsOffline,
  useDeactivateResource,
  useDeviceFields,
  useFieldOptions,
  useRelatedList,
  useResourceRow,
  useResourceSummary,
} from './data';
import { DeviceOnlyNotice } from './DeviceOnlyNotice';
import { apiDateToTyped, isVisible } from './formModel';
import { ResourceActionDialog } from './ResourceActionDialog';
import { ResourceDocumentDialog } from './ResourceDocumentDialog';
import type {
  ColumnConfig,
  DetailSectionConfig,
  DetailSummaryConfig,
  FieldConfig,
  ImageFieldConfig,
  MultiSelectFieldConfig,
  RelatedListConfig,
  ResourceActionConfig,
  ResourceConfig,
  ResourceDocumentConfig,
  ResourceRow,
  RowsFieldConfig,
  SelectFieldConfig,
  SimpleFieldConfig,
} from './types';

const MONEY_DECIMALS = 2;
/** Decimales de un campo `decimal` que no los declara, como en el formulario. */
const DEFAULT_DECIMALS = 2;

function plainValue(field: SimpleFieldConfig, value: unknown): string {
  if (field.type === 'switch') {
    return value === true ? t('common.yes') : t('common.no');
  }
  if (value === null || value === undefined || value === '') {
    return t('common.emptyValue');
  }
  if (field.type === 'integer' || field.type === 'decimal') {
    // Un prefijo es el de la moneda: el dinero siempre lleva sus dos decimales.
    const minDecimals = field.prefix ? MONEY_DECIMALS : 0;
    const maxDecimals = field.decimals ?? (field.type === 'decimal' ? DEFAULT_DECIMALS : 0);
    const number = formatDecimal(value as string | number, maxDecimals, minDecimals);
    return `${field.prefix ?? ''}${number}${field.suffix ? ` ${field.suffix}` : ''}`;
  }
  if (field.type === 'date') {
    return apiDateToTyped(String(value));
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
              <SimpleValue
                field={child}
                key={child.name}
                value={
                  (child.type === 'integer' || child.type === 'decimal') && child.virtual
                    ? child.virtual.initial(row)
                    : row[child.name]
                }
              />
            ))}
          </Row>
        </Card>
      ))}
    </Stack>
  );
}

/** Datos de solo lectura: etiqueta arriba, valor (o etiqueta de color) abajo. */
function DetailValues<Item>({
  columns,
  row,
  icon,
}: {
  columns: ColumnConfig<Item>[];
  row: Item;
  icon: IconName;
}) {
  const render = useColumnRenderer();
  return (
    <Row gap="lg" wrap>
      {columns
        .filter((column) => column.visible?.(row) ?? true)
        .map((column) => (
          <Stack gap="xs" key={column.key}>
            <Text size="sm" tone="muted">
              {column.title}
            </Text>
            {wrapText(render(column, row, icon))}
          </Stack>
        ))}
    </Row>
  );
}

function DetailSummary<Row>({
  summary,
  row,
  icon,
}: {
  summary: DetailSummaryConfig<Row>;
  row: Row;
  icon: IconName;
}) {
  const can = usePermissions();
  const allowed = can(summary.permission);
  const result = useResourceSummary(summary.path, summary.query(row), allowed);
  if (!allowed) {
    return null;
  }
  return (
    <Card gap="md" padding="lg" title={summary.title}>
      {result.isPending ? <LoadingState /> : null}
      {result.isError ? (
        <ErrorState message={errorMessage(result.error)} onRetry={() => void result.refetch()} />
      ) : null}
      {result.data ? <DetailValues columns={summary.items} icon={icon} row={result.data} /> : null}
    </Card>
  );
}

/** Un valor de texto se envuelve en `Text`; una etiqueta o miniatura va tal cual. */
function wrapText(content: ReactNode): ReactNode {
  return typeof content === 'string' ? <Text>{content}</Text> : content;
}

function FieldValues({
  fields,
  values,
}: {
  fields: FieldConfig[];
  values: Record<string, unknown>;
}) {
  const visible = fields.filter((field) => isVisible(field, values));
  return visible.map((field, index) => (
    <Stack gap="md" key={field.name}>
      {index > 0 ? <Divider /> : null}
      <FieldValue field={field} value={values[field.name]} />
    </Stack>
  ));
}

function DetailSection<Row>({
  section,
  row,
  icon,
}: {
  section: DetailSectionConfig<Row>;
  row: Row;
  icon: IconName;
}) {
  const columns = useTableColumns(section.columns, icon);
  const items = section.items(row);
  return (
    <Card gap="md" padding="lg" title={section.title}>
      {items.length === 0 ? (
        <Text tone="muted">
          {typeof section.emptyText === 'string' ? section.emptyText : section.emptyText(row)}
        </Text>
      ) : (
        <DataTable
          accessibilityLabel={section.title}
          columns={columns}
          getRowKey={section.itemKey}
          rows={items}
        />
      )}
    </Card>
  );
}

/** Registros de otro recurso ligados a este, en una tabla que abre cada uno. */
function RelatedList<Row>({
  related,
  row,
  icon,
}: {
  related: RelatedListConfig<Row>;
  row: Row;
  icon: IconName;
}) {
  const router = useRouter();
  const can = usePermissions();
  const allowed = can(related.permission);
  const list = useRelatedList(related, related.query(row), allowed);
  const columns = useTableColumns(related.columns, icon);
  if (!allowed) {
    return null;
  }
  const href = related.href;
  return (
    <Card gap="md" padding="lg" title={related.title}>
      {list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : (
        <DataTable
          accessibilityLabel={related.title}
          columns={columns}
          emptyDescription={related.emptyText}
          emptyTitle={related.title}
          getRowKey={related.itemKey}
          loading={list.isPending}
          onRowPress={href ? (item) => router.push(href(item)) : undefined}
          rows={list.data?.results ?? []}
        />
      )}
    </Card>
  );
}

export interface ResourceDetailScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** Ruta de la lista en la app: `/catalog/products`. */
  basePath: string;
  id: string;
}

/**
 * Detalle de solo lectura de cualquier recurso: sus datos, sus secciones y sus
 * acciones (editar, inactivar, operaciones y documentos), según permisos.
 */
export function ResourceDetailScreen<Row extends ResourceRow>({
  config,
  basePath,
  id,
}: ResourceDetailScreenProps<Row>) {
  const router = useRouter();
  const can = usePermissions();
  const { showToast } = useToast();
  const row = useResourceRow(config, id);
  const deviceFields = useDeviceFields(config);
  const deactivate = useDeactivateResource(config);
  const actionsOffline = useActionsOffline(config);
  const [confirming, setConfirming] = useState(false);
  const [openAction, setOpenAction] = useState<ResourceActionConfig<Row> | null>(null);
  const [openDocument, setOpenDocument] = useState<ResourceDocumentConfig | null>(null);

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
  // Del registro que guarda el dispositivo en parte solo se muestra eso: lo que
  // calcula o entrega la API (resúmenes, listas, operaciones) espera a la conexión.
  const complete = deviceFields === null;
  const actions = (complete ? (config.actions ?? []) : []).filter(
    (action) => can(action.permission) && (action.available?.(data) ?? true),
  );
  const links = (complete ? (config.links ?? []) : []).filter(
    (link) => can(link.permission) && (link.available?.(data) ?? true),
  );
  const documents = complete ? (config.documents ?? []) : [];
  const sections = (complete ? (config.sections ?? []) : []).filter(
    (section) => section.permission === undefined || can(section.permission),
  );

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
        <Row gap="sm" wrap>
          {documents.map((document) => (
            <Button
              icon={document.icon}
              key={document.key}
              label={document.label}
              onPress={() => setOpenDocument(document)}
              variant="secondary"
            />
          ))}
          {links.map((link) => (
            <Button
              icon={link.icon}
              key={link.key}
              label={link.label}
              onPress={() => router.push(link.href(data))}
              variant="secondary"
            />
          ))}
          {actions.map((action) => (
            <Button
              disabled={actionsOffline}
              icon={action.icon}
              key={action.key}
              label={action.label}
              onPress={() => setOpenAction(action)}
              variant={action.variant ?? 'primary'}
            />
          ))}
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
      {deviceFields ? <DeviceOnlyNotice config={config} fields={deviceFields} /> : null}
      {actionsOffline && actions.length > 0 ? (
        <Banner
          message={t('resource.actionsOffline', {
            actions: actions.map((action) => action.label).join(', '),
          })}
          tone="warning"
        />
      ) : null}
      <Card gap="md" padding="lg">
        {deviceFields ? (
          <FieldValues
            fields={config.fields.filter((field) => deviceFields.has(field.name))}
            values={values}
          />
        ) : config.details ? (
          <DetailValues columns={config.details} icon={config.icon} row={data} />
        ) : (
          <FieldValues fields={config.fields} values={values} />
        )}
      </Card>
      {(complete ? (config.summaries ?? []) : []).map((summary) => (
        <DetailSummary icon={config.icon} key={summary.key} row={data} summary={summary} />
      ))}
      {(complete ? (config.related ?? []) : []).map((related) => (
        <RelatedList icon={config.icon} key={related.key} related={related} row={data} />
      ))}
      {sections.map((section) => (
        <DetailSection icon={config.icon} key={section.key} row={data} section={section} />
      ))}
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
      {openAction ? (
        <ResourceActionDialog
          action={openAction}
          config={config}
          id={id}
          onClose={() => setOpenAction(null)}
        />
      ) : null}
      {openDocument ? (
        <ResourceDocumentDialog
          config={config}
          document={openDocument}
          id={id}
          onClose={() => setOpenDocument(null)}
        />
      ) : null}
    </Screen>
  );
}
