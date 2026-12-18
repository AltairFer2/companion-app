import { useRouter } from 'expo-router';
import { useState } from 'react';

import type { ImportReport, ImportRow } from '@/core/api';
import { errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import type { LocalFile } from '@/core/media';
import type {
  DataTableColumn,
  DataTablePagination,
  DataTableRowAction,
  PickedFile,
  Tone,
} from '@/ui';
import {
  Badge,
  Banner,
  Button,
  Card,
  DataTable,
  ErrorState,
  FileButton,
  LoadingState,
  Row,
  Screen,
  Select,
  Stack,
  Text,
} from '@/ui';

import { PAGE_SIZE, useImportFile } from './data';
import type { ImportOverrides, RowOverrides } from './importCorrections';
import { ImportRowDialog } from './ImportRowDialog';
import type { ResourceConfig, ResourceRow } from './types';

/**
 * Tipos de archivo que se aceptan. Las extensiones sirven al navegador; los
 * tipos MIME, a Android, que nombra el CSV de varias formas.
 */
export const IMPORT_ACCEPT: readonly string[] = [
  '.xlsx',
  '.csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/comma-separated-values',
  'application/vnd.ms-excel',
  'text/plain',
];

type Mapping = Record<string, string | null>;

const ROW_NUMBER_WIDTH = 64;
const RESULT_WIDTH = 120;

const ACTION_TONE: Record<ImportRow['action'], Tone> = {
  created: 'success',
  updated: 'info',
  failed: 'danger',
};

const ACTION_LABEL: Record<ImportRow['action'], string> = {
  created: t('resource.importCreated'),
  updated: t('resource.importUpdated'),
  failed: t('resource.importFailed'),
};

/** Una fila tal como se muestra: con correcciones que aún no revisa la API, su resultado ya no vale. */
interface ShownRow extends ImportRow {
  pending: boolean;
}

const ROW_COLUMNS: DataTableColumn<ShownRow>[] = [
  { key: 'row', title: t('resource.importRow'), width: ROW_NUMBER_WIDTH, align: 'right' },
  { key: 'title', title: t('resource.importName') },
  {
    key: 'action',
    title: t('resource.importResult'),
    width: RESULT_WIDTH,
    render: (row) =>
      row.pending ? (
        <Badge label={t('resource.importCorrected')} tone="primary" />
      ) : (
        <Badge label={ACTION_LABEL[row.action]} tone={ACTION_TONE[row.action]} />
      ),
  },
  {
    key: 'message',
    title: t('resource.importMessage'),
    render: (row) => (
      <Text tone={row.pending ? 'muted' : undefined}>
        {row.pending ? t('resource.importPendingRow') : row.message}
      </Text>
    ),
  },
];

/** Filas con error primero: son las que hay que revisar. */
function shownRows(rows: readonly ImportRow[], pending: ReadonlySet<number>): ShownRow[] {
  return [...rows]
    .sort((a, b) => Number(b.action === 'failed') - Number(a.action === 'failed'))
    .map((row) => ({ ...row, pending: pending.has(row.row) }));
}

/** Los datos de una fila con las correcciones que lleva. */
function rowValues(row: ImportRow, overrides: ImportOverrides): RowOverrides {
  return { ...row.values, ...overrides[String(row.row)] };
}

function toLocalFile(picked: PickedFile): LocalFile {
  return { uri: picked.uri, name: picked.name, mimeType: picked.mimeType, file: picked.file };
}

interface ColumnMappingProps {
  report: ImportReport;
  disabled: boolean;
  onChange: (mapping: Mapping) => void;
}

/** Qué columna del archivo trae cada dato. Se puede corregir antes de guardar. */
function ColumnMapping({ report, disabled, onChange }: ColumnMappingProps) {
  const options = report.columns.map((column) => ({ value: column, label: column }));
  return (
    <Card title={t('resource.importColumns')}>
      <Text tone="muted">{t('resource.importColumnsHelp')}</Text>
      {report.available_fields.map((field) => (
        <Select
          clearable={!field.is_required}
          disabled={disabled}
          key={field.key}
          label={
            field.is_required ? t('resource.importRequired', { title: field.title }) : field.title
          }
          onChange={(column) => onChange({ ...report.mapping, [field.key]: column })}
          options={options}
          placeholder={t('resource.importSkip')}
          value={report.mapping[field.key] ?? null}
        />
      ))}
    </Card>
  );
}

interface ImportRowsProps {
  rows: readonly ShownRow[];
  /** Sin él, las filas no se pueden corregir. */
  onCorrect?: (row: ImportRow) => void;
}

function ImportRows({ rows, onCorrect }: ImportRowsProps) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pagination: DataTablePagination | undefined =
    pageCount > 1
      ? {
          page,
          pageCount,
          hasPrevious: page > 1,
          hasNext: page < pageCount,
          onPrevious: () => setPage((current) => Math.max(1, current - 1)),
          onNext: () => setPage((current) => Math.min(pageCount, current + 1)),
        }
      : undefined;
  return (
    <DataTable
      accessibilityLabel={t('resource.importRows')}
      columns={ROW_COLUMNS}
      getRowActions={(row): DataTableRowAction[] =>
        onCorrect
          ? [
              {
                key: 'correct',
                label: t('resource.importCorrectRow', { row: row.row }),
                icon: 'pencil-outline',
                onPress: () => onCorrect(row),
              },
            ]
          : []
      }
      getRowKey={(row) => String(row.row)}
      pagination={pagination}
      rows={visible}
    />
  );
}

export interface ResourceImportScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** Ruta de la lista del recurso, a la que se vuelve al terminar. */
  basePath: string;
}

/**
 * Trae registros de un archivo de Excel o CSV. Primero la API revisa el
 * archivo y dice qué haría con cada fila; nada se guarda hasta confirmar.
 */
export function ResourceImportScreen<Row extends ResourceRow>({
  config,
  basePath,
}: ResourceImportScreenProps<Row>) {
  const router = useRouter();
  const importFile = useImportFile(config);
  const [file, setFile] = useState<LocalFile | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<ImportOverrides>({});
  // Filas corregidas que la API todavía no revisa: su resultado en la tabla ya no vale.
  const [pending, setPending] = useState<ReadonlySet<number>>(new Set());
  const [correcting, setCorrecting] = useState<ImportRow | null>(null);
  const title = config.title.toLowerCase();

  function send(
    target: LocalFile,
    mapping: Mapping | undefined,
    confirm: boolean,
    corrections: ImportOverrides = overrides,
  ) {
    importFile.mutate(
      { file: target, mapping, confirm, overrides: corrections },
      {
        onSuccess: (next) => {
          setReport(next);
          setPending(new Set());
        },
      },
    );
  }

  function choose(picked: PickedFile) {
    const local = toLocalFile(picked);
    setPickError(null);
    setFile(local);
    setReport(null);
    setOverrides({});
    setPending(new Set());
    send(local, undefined, false, {});
  }

  function applyCorrection(row: ImportRow, changes: RowOverrides) {
    if (Object.keys(changes).length === 0) {
      return;
    }
    const key = String(row.row);
    setOverrides((current) => ({ ...current, [key]: { ...current[key], ...changes } }));
    setPending((current) => new Set(current).add(row.row));
  }

  const totals = report?.totals;
  const toSave = totals ? totals.created + totals.updated : 0;
  const working = importFile.isPending;
  const missing = report
    ? report.available_fields.filter((field) => report.missing_fields.includes(field.key))
    : [];

  return (
    <Screen subtitle={file?.name} title={t('resource.importTitle', { title: config.title })}>
      <Stack gap="md">
        <Card>
          <Text>{t('resource.importIntro', { title })}</Text>
          <Row>
            <FileButton
              accept={IMPORT_ACCEPT}
              disabled={working}
              icon="file-upload-outline"
              label={file ? t('resource.importChooseAnother') : t('resource.importChoose')}
              onError={setPickError}
              onPick={choose}
              variant={file ? 'secondary' : 'primary'}
            />
          </Row>
          {pickError ? <Text tone="danger">{pickError}</Text> : null}
        </Card>

        {working ? <LoadingState label={t('resource.importReading')} /> : null}
        {importFile.isError ? <ErrorState message={errorMessage(importFile.error)} /> : null}

        {report && totals ? (
          <>
            {report.applied ? (
              <Banner
                actionLabel={t('resource.importDone', { title })}
                message={t('resource.importAppliedSummary', totals)}
                onAction={() => router.push(basePath)}
                tone="success"
              />
            ) : (
              <>
                <ColumnMapping
                  disabled={working}
                  onChange={(mapping) => file && send(file, mapping, false)}
                  report={report}
                />
                {missing.length > 0 ? (
                  <Banner
                    message={t('resource.importMissing', {
                      fields: missing.map((field) => `«${field.title}»`).join(', '),
                    })}
                    tone="warning"
                  />
                ) : (
                  <Banner
                    message={t('resource.importSummary', totals)}
                    tone={totals.failed > 0 ? 'warning' : 'info'}
                  />
                )}
              </>
            )}
            {!report.applied && pending.size > 0 ? (
              <Banner message={t('resource.importPending', { count: pending.size })} tone="info" />
            ) : null}
            {missing.length > 0 ? null : (
              <ImportRows
                onCorrect={report.applied || working ? undefined : setCorrecting}
                rows={shownRows(report.rows, pending)}
              />
            )}
            {report.applied || missing.length > 0 ? null : (
              <Row>
                {pending.size > 0 ? (
                  <Button
                    disabled={working}
                    icon="refresh"
                    label={t('resource.importReview', { count: pending.size })}
                    onPress={() => file && send(file, report.mapping, false)}
                  />
                ) : (
                  <Button
                    disabled={toSave === 0 || working}
                    icon="content-save-outline"
                    label={
                      toSave === 0
                        ? t('resource.importNothing')
                        : t('resource.importConfirm', { count: toSave })
                    }
                    onPress={() => file && send(file, report.mapping, true)}
                  />
                )}
              </Row>
            )}
            {correcting ? (
              <ImportRowDialog
                fields={report.available_fields}
                onApply={(changes) => applyCorrection(correcting, changes)}
                onClose={() => setCorrecting(null)}
                row={correcting}
                values={rowValues(correcting, overrides)}
              />
            ) : null}
          </>
        ) : null}
      </Stack>
    </Screen>
  );
}
