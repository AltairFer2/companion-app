import { zodResolver } from '@hookform/resolvers/zod';
import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { RefObject } from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

import { ApiError, errorMessage } from '@/core/api';
import { t } from '@/core/i18n';
import { usePermissions } from '@/core/permissions';
import {
  Banner,
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  LoadingState,
  Row,
  Screen,
  useToast,
} from '@/ui';

import { useDeviceFields, useResourceRow, useSaveResource, useSingleOffline } from './data';
import { DeviceOnlyNotice } from './DeviceOnlyNotice';
import type { FormValues } from './formModel';
import {
  buildSchema,
  emptyValues,
  flattenFieldErrors,
  toFormValues,
  toRequestBody,
} from './formModel';
import { FormPreview } from './FormPreview';
import { ResourceFields } from './ResourceFields';
import type { FieldConfig, ResourceConfig, ResourceRow } from './types';

/**
 * Lo que la persona cambió en un registro y todavía no guarda. Vive solo en
 * memoria, mientras la pantalla siga abierta, y vale para la sesión y el
 * registro en que se escribió.
 */
interface UnsavedEdits {
  owner: QueryClient;
  id: string | undefined;
  values: FormValues;
}

/** Lo conservado, si es de esta sesión y de este registro. De otro modo, nada. */
function editsFor(
  kept: UnsavedEdits | null | undefined,
  owner: QueryClient,
  id: string | undefined,
): FormValues {
  return kept?.owner === owner && kept.id === id ? kept.values : {};
}

function sameValue(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

interface FormProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  basePath: string;
  /** Registro que se edita. Sin él, el formulario crea uno nuevo. */
  row?: Row;
  /** Valores ya puestos en un registro nuevo, como el cliente al dar un crédito desde él. */
  initialValues?: Readonly<Record<string, string>>;
  /** Los únicos campos que se ven y se envían ahora. Con `null`, todos. */
  deviceFields: ReadonlySet<string> | null;
  /**
   * Dónde se conserva lo que la persona cambió cuando el formulario se reinicia
   * porque el registro llegó de otro origen. Sin él, un reinicio empieza de cero.
   */
  unsaved?: RefObject<UnsavedEdits | null>;
  /** Si la pantalla sigue abierta, aunque este formulario se haya reiniciado. */
  screenOpen: RefObject<boolean>;
  onSaved?: (saved: Row) => void;
}

/** Un registro nuevo con los valores que llegaron en la dirección, si el campo existe. */
function newRecordValues(
  fields: readonly FieldConfig[],
  initialValues: Readonly<Record<string, string>> = {},
): FormValues {
  const values = emptyValues(fields);
  for (const field of fields) {
    const given = initialValues[field.name];
    if (given !== undefined && (field.type === 'select' || field.type === 'text')) {
      values[field.name] = given;
    }
  }
  return values;
}

function Form<Row extends ResourceRow>({
  config,
  basePath,
  row,
  initialValues,
  deviceFields,
  unsaved,
  screenOpen,
  onSaved,
}: FormProps<Row>) {
  const router = useRouter();
  // La sesión en que se abrió este formulario: lo que aquí se escriba es de ella,
  // aunque el formulario alcance a ver el cambio a otra antes de desmontarse.
  const [owner] = useState(useQueryClient());
  const { showToast } = useToast();
  const save = useSaveResource(config);
  // La conexión puede irse con el formulario abierto: lo escrito se queda a la vista.
  const offline = useSingleOffline(config);
  const can = usePermissions();
  const permitted = useMemo(
    () => config.fields.filter((field) => field.permission === undefined || can(field.permission)),
    [config.fields, can],
  );
  // Lo que no se ve tampoco se valida ni se envía: un campo que el dispositivo
  // no guarda no viaja vacío ni borra lo que la API ya tiene.
  const fields = useMemo(
    () => (deviceFields ? permitted.filter((field) => deviceFields.has(field.name)) : permitted),
    [permitted, deviceFields],
  );
  const schema = useMemo(() => buildSchema(fields), [fields]);
  // Con todos los permitidos: en un registro nuevo, los que hoy no se ven
  // aparecen ya con su valor inicial cuando vuelve la conexión.
  const recordValues = useMemo(
    () =>
      row
        ? toFormValues(permitted, row as Record<string, unknown>)
        : newRecordValues(permitted, initialValues),
    [permitted, row, initialValues],
  );
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: recordValues });
  const [droppedLabels, setDroppedLabels] = useState<string[]>([]);
  const settled = save.isSuccess;

  useLayoutEffect(() => {
    if (!unsaved) {
      return undefined;
    }
    const id = row?.id;
    const recovered = editsFor(unsaved.current, owner, id);
    for (const { name } of fields.filter((field) => field.name in recovered)) {
      form.setValue(name, recovered[name], { shouldDirty: true });
    }
    return () => {
      // Al reiniciarse se lleva lo que la persona cambió: lo que hoy se ve y es
      // distinto del registro, y lo que ya traía en campos que hoy no se ven.
      const kept = editsFor(unsaved.current, owner, id);
      const values: FormValues = {};
      for (const { name } of permitted) {
        const visible = fields.some((field) => field.name === name);
        if (visible && !sameValue(form.getValues(name), recordValues[name])) {
          values[name] = form.getValues(name);
        } else if (!visible && name in kept) {
          values[name] = kept[name];
        }
      }
      unsaved.current = settled ? null : { owner, id, values };
    };
  }, [unsaved, owner, row?.id, fields, permitted, recordValues, form, settled]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace(basePath));

  /** Los campos que hoy no se ven y traen un cambio que guardar ahora dejaría fuera. */
  const droppedEdits = (): string[] => {
    const kept = editsFor(unsaved?.current, owner, row?.id);
    return permitted
      .filter((field) => !fields.includes(field))
      .filter(({ name }) => name in kept || !sameValue(form.getValues(name), recordValues[name]))
      .map(({ label }) => label);
  };

  const submit = form.handleSubmit((values) => {
    const body = toRequestBody(fields, values);
    if (row?.version !== undefined) {
      // La versión viaja de vuelta: si alguien más cambió el registro, la API lo avisa.
      body.version = row.version;
    }
    // Con la promesa y no con los avisos de `mutate`: la versión nueva reinicia este
    // formulario, y `mutate` calla si eso pasa antes de que termine de refrescarse todo.
    return save.mutateAsync({ id: row?.id, body }).then(
      (saved) => {
        showToast({
          message: t('resource.saved', { name: config.describe(saved) }),
          tone: 'success',
        });
        // Quien ya se fue a otra pantalla no debe retroceder desde ella.
        if (!screenOpen.current) {
          return;
        }
        if (onSaved) {
          onSaved(saved);
        } else {
          leave();
        }
      },
      (error: unknown) => {
        if (!(error instanceof ApiError)) {
          return;
        }
        for (const [path, message] of Object.entries(flattenFieldErrors(error.fields))) {
          form.setError(path, { message });
        }
      },
    );
  });

  return (
    <Card gap="lg" padding="lg">
      {deviceFields ? <DeviceOnlyNotice config={config} fields={deviceFields} /> : null}
      {offline ? (
        <Banner
          message={t('resource.singleOffline', { title: config.title })}
          title={t('sync.offlineTitle')}
          tone="warning"
        />
      ) : null}
      {save.isError ? <Banner message={errorMessage(save.error)} tone="danger" /> : null}
      <FormProvider {...form}>
        <ResourceFields
          control={form.control}
          disabled={save.isPending}
          errors={form.formState.errors}
          fields={fields}
          suggest={config.suggest}
        />
      </FormProvider>
      <Row gap="sm" justify="end" wrap>
        {config.preview ? (
          <FormPreview
            disabled={offline || save.isPending}
            fields={fields}
            form={form}
            preview={config.preview}
          />
        ) : null}
        <Button
          disabled={save.isPending}
          label={t('common.cancel')}
          onPress={leave}
          variant="secondary"
        />
        <Button
          disabled={offline}
          label={t('resource.save')}
          loading={save.isPending}
          onPress={() => {
            const dropped = droppedEdits();
            if (dropped.length > 0) {
              setDroppedLabels(dropped);
            } else {
              void submit();
            }
          }}
        />
      </Row>
      <ConfirmDialog
        cancelLabel={t('resource.droppedEditsCancel')}
        confirmLabel={t('resource.droppedEditsConfirm')}
        message={t('resource.droppedEditsMessage', { fields: droppedLabels.join(', ') })}
        onCancel={() => setDroppedLabels([])}
        onConfirm={() => {
          setDroppedLabels([]);
          void submit();
        }}
        testID="resource-dropped-edits"
        title={t('resource.droppedEditsTitle')}
        visible={droppedLabels.length > 0}
      />
    </Card>
  );
}

export interface ResourceFormScreenProps<Row extends ResourceRow> {
  config: ResourceConfig<Row>;
  /** Ruta de la lista en la app: `/catalog/products`. */
  basePath: string;
  /** Id del registro a editar. Sin él, la pantalla crea uno nuevo. */
  id?: string;
  /**
   * Qué hacer al guardar. Sin él, la pantalla regresa a la lista; con él, se
   * queda en el formulario: es el caso de un registro único, como el negocio.
   */
  onSaved?: (saved: Row) => void;
  /** Valores ya puestos en un registro nuevo. */
  initialValues?: Readonly<Record<string, string>>;
}

/** Formulario de cualquier recurso, armado con su configuración de campos. */
export function ResourceFormScreen<Row extends ResourceRow>({
  config,
  basePath,
  id,
  onSaved,
  initialValues,
}: ResourceFormScreenProps<Row>) {
  const row = useResourceRow(config, id);
  const deviceFields = useDeviceFields(config);
  const unsaved = useRef<UnsavedEdits | null>(null);
  const screenOpen = useRef(true);
  useEffect(() => {
    screenOpen.current = true;
    return () => {
      screenOpen.current = false;
    };
  }, []);
  const title =
    id === undefined
      ? t('resource.new', { singular: config.singular })
      : t('resource.edit', { singular: config.singular });

  if (id !== undefined && row.isPending) {
    return (
      <Screen title={title}>
        <LoadingState />
      </Screen>
    );
  }
  if (id !== undefined && row.isError) {
    return (
      <Screen title={title}>
        <ErrorState message={errorMessage(row.error)} onRetry={() => void row.refetch()} />
      </Screen>
    );
  }

  return (
    <Screen title={title}>
      {/*
        La llave reinicia el formulario cuando llega una versión nueva del registro, y
        también cuando el registro cambia de origen: los valores que entregó la API no
        se quedan en un formulario que ya lee del dispositivo. De un recurso que vive
        en el dispositivo, donde la sincronización puede dejar otra versión mientras
        se edita, el formulario nuevo recupera lo que la persona había cambiado.
      */}
      <Form
        basePath={basePath}
        config={config}
        deviceFields={deviceFields}
        initialValues={initialValues}
        key={id === undefined ? 'new' : `${deviceFields ? 'device' : 'api'}:${row.data?.version}`}
        onSaved={onSaved}
        row={row.data}
        screenOpen={screenOpen}
        unsaved={config.local ? unsaved : undefined}
      />
    </Screen>
  );
}
