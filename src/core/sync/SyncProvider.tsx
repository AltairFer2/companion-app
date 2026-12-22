import type { CommonPowerSyncDatabase, Schema, SyncStatus } from '@powersync/common';
import type { ReactNode } from 'react';
import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import type { SessionSummary } from '@/core/api';
import type { SessionState } from '@/core/auth';
import { useApi, useSessionStore, useSessionSummary } from '@/core/auth';
import { t } from '@/core/i18n';
import { ConfirmDialog, ErrorState, useToast } from '@/ui';

import { ApiAuthenticator } from './authenticator';
import { openDatabase } from './database';
import type { LockReason, OpenDatabase, OpenedDatabase } from './database.types';
import { buildSchema } from './schema';
import type { LocalTable, RejectedChange } from './types';
import { UNVERIFIED_VERSION, uploadPending } from './upload';

/** Si al abrir no hay conexión, cada cuánto se vuelve a intentar. */
const RECONNECT_DELAY_MS = 10_000;
/** Junta los cambios locales seguidos antes de refrescar las pantallas. */
const CHANGE_THROTTLE_MS = 300;
const REJECTION_TOAST_MS = 8000;
const KEPT_ON_SIGN_OUT_TOAST_MS = 10_000;
const VERSION_CONFLICT = 'conflicto_version';

/** Lo que se le dice a la persona de un cambio que no quedó guardado. */
function rejectionMessage(change: RejectedChange): string {
  if (change.code === VERSION_CONFLICT) {
    return t('sync.conflict');
  }
  if (change.code === UNVERIFIED_VERSION) {
    return t('sync.unverified');
  }
  return t('sync.rejected', { message: change.message });
}

interface SyncContextValue {
  database: CommonPowerSyncDatabase;
  localByPath: ReadonlyMap<string, LocalTable>;
}

const SyncContext = createContext<SyncContextValue | null>(null);

export type LocalResources = readonly (readonly [string, LocalTable])[];

export interface SyncProviderProps {
  children: ReactNode;
  /** Recursos que viven en el dispositivo, con su ruta en la API. */
  resources: LocalResources;
  /**
   * Prefijo de la base, uno por entorno: `companion_dev`. Cada persona en cada
   * negocio tiene su propio archivo (`companion_dev_<negocio>_<persona>.db`).
   */
  dbName: string;
  /** Algo cambió en la base local: lo que se muestra debe volver a leerse. */
  onLocalChange: () => void;
  /** Las pruebas pasan su propia base. */
  open?: OpenDatabase;
}

/**
 * De quién es una base: una persona en un negocio. Lo de otra cuenta, u otro
 * negocio de la misma persona, queda en otro archivo: nunca se muestra ni se
 * sube con esta sesión, aunque el navegador se haya cerrado sin salir.
 */
function ownerOf(summary: SessionSummary): string {
  return `${summary.business.id}_${summary.user.id}`;
}

/** La sesión abierta es de esta persona en este negocio. */
function isOwnedBy(state: SessionState, owner: string): boolean {
  return state.status === 'signedIn' && ownerOf(state.summary) === owner;
}

type ReadyDatabase = Extract<OpenedDatabase, { status: 'ready' }>;

/**
 * Cuántos guardados quedan sin subir. Se cuentan transacciones, no filas de la
 * cola: guardar un producto con su presentación es un cambio, aunque sean dos filas.
 */
async function pendingSaves(database: CommonPowerSyncDatabase): Promise<number> {
  const { count } = await database.get<{ count: number }>(
    'SELECT count(DISTINCT tx_id) AS count FROM ps_crud',
  );
  return count;
}

/**
 * Suelta la base al desmontar. Si la sesión solo cambió de negocio (o se recargó
 * el código), la cierra y conserva su cola hasta que su dueño vuelva. Si la
 * sesión terminó:
 * - en claro, borra los datos y la cola: en el dispositivo no queda nada del negocio;
 * - cifrada y con cambios sin subir, la cierra y conserva el archivo y su llave,
 *   y avisa cuántos cambios quedaron;
 * - cifrada y con la cola vacía, borra los datos, el archivo y su llave.
 */
async function release(
  { database, remove }: ReadyDatabase,
  signedOut: boolean,
  onKept: (pending: number) => void,
): Promise<void> {
  if (!signedOut) {
    await database.close();
    return;
  }
  if (!remove) {
    await database.disconnectAndClear().finally(() => database.close());
    return;
  }
  const pending = await pendingSaves(database);
  if (pending > 0) {
    await database.close();
    onKept(pending);
    return;
  }
  await database.disconnectAndClear();
  await database.close();
  await remove();
}

const FAILED_TO_OPEN: OpenedDatabase = { status: 'locked', reason: 'failed' };

type LocalDatabaseState =
  | { status: 'ready'; database: CommonPowerSyncDatabase }
  | { status: 'locked'; reason: LockReason }
  | { status: 'opening' };

/** Abre la base de la sesión y la entrega cuando está lista; ver `release` para el cierre. */
function useLocalDatabase(
  open: OpenDatabase,
  schema: Schema,
  filename: string | null,
): LocalDatabaseState {
  const store = useSessionStore();
  const { showToast } = useToast();
  const [opened, setOpened] = useState<{ filename: string; result: OpenedDatabase } | null>(null);
  const onKept = useEffectEvent((pending: number) =>
    showToast({
      tone: 'warning',
      durationMs: KEPT_ON_SIGN_OUT_TOAST_MS,
      message: t('sync.keptOnSignOut', { count: pending }),
    }),
  );
  useEffect(() => {
    if (!filename) {
      return undefined;
    }
    const opening = open(schema, filename).catch(() => FAILED_TO_OPEN);
    let active = true;
    void opening.then((result) => {
      if (active) {
        setOpened({ filename, result });
      }
    });
    return () => {
      active = false;
      const signedOut = store.getState().status === 'signedOut';
      void opening.then((result) =>
        result.status === 'ready'
          ? release(result, signedOut, (pending) => onKept(pending)).catch(() => undefined)
          : undefined,
      );
    };
  }, [open, schema, filename, store]);
  // En cuanto la sesión cambia de dueño, la base anterior deja de entregarse,
  // aunque la nueva todavía no termine de abrir.
  const result = opened?.filename === filename ? opened.result : null;
  if (!result) {
    return { status: 'opening' };
  }
  if (result.status === 'locked') {
    return result;
  }
  return result.database.closed
    ? { status: 'opening' }
    : { status: 'ready', database: result.database };
}

/**
 * Conecta la base con PowerSync y sube lo pendiente; reintenta si abrió sin
 * conexión. Si la sesión ya no es de su dueño (cambió de negocio), esta base no
 * pide token ni sube su cola: lo pendiente espera a que su dueño vuelva.
 */
function useConnection(
  database: CommonPowerSyncDatabase,
  tables: readonly LocalTable[],
  owner: string,
) {
  const api = useApi();
  const store = useSessionStore();
  const { showToast } = useToast();
  const onRejected = useEffectEvent((change: RejectedChange) =>
    showToast({
      tone: 'warning',
      durationMs: REJECTION_TOAST_MS,
      message: rejectionMessage(change),
    }),
  );

  useEffect(() => {
    const ownsSession = () => isOwnedBy(store.getState(), owner);
    const authenticator = new ApiAuthenticator(api, ownsSession);
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = async () => {
      try {
        // Si la app abrió sin conexión, primero se renueva la sesión: los permisos
        // vigentes de la API llegan antes de pedir el token o subir la cola.
        if (!(await store.renewIfOpenedOffline())) {
          throw new Error('La sesión todavía no se renueva.');
        }
        // La dirección de PowerSync llega con el token: la decide la API.
        const { endpoint } = await authenticator.token();
        if (!cancelled) {
          await database.connect({
            powerSyncEndpoint: endpoint,
            authenticator,
            upload: ({ database: connected }) =>
              uploadPending(connected, api, tables, (change) => onRejected(change), ownsSession),
          });
        }
      } catch {
        // Sin conexión al abrir: se trabaja con lo local y se vuelve a intentar.
        if (!cancelled) {
          retry = setTimeout(() => void connect(), RECONNECT_DELAY_MS);
        }
      }
    };
    void connect();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [api, database, tables, owner, store]);
}

function useLocalChanges(database: CommonPowerSyncDatabase, schema: Schema, onChange: () => void) {
  const changed = useEffectEvent(onChange);
  useEffect(
    () =>
      database.onChange(
        { onChange: () => changed() },
        {
          // Lo que la cola guarda para sí no cambia nada en pantalla.
          tables: schema.tables.filter((table) => !table.localOnly).map((table) => table.name),
          throttleMs: CHANGE_THROTTLE_MS,
        },
      ),
    [database, schema],
  );
}

interface ConnectedProps {
  database: CommonPowerSyncDatabase;
  owner: string;
  schema: Schema;
  tables: readonly LocalTable[];
  onLocalChange: () => void;
}

/** Lo que solo corre con la base ya abierta. */
function Connected({ database, owner, schema, tables, onLocalChange }: ConnectedProps) {
  useConnection(database, tables, owner);
  useLocalChanges(database, schema, onLocalChange);
  return <ConnectionLostNotice database={database} />;
}

/** Base local y sincronización de la sesión abierta. */
export function SyncProvider({
  children,
  resources,
  dbName,
  onLocalChange,
  open = openDatabase,
}: SyncProviderProps) {
  const summary = useSessionSummary();
  const tables = useMemo(() => resources.map(([, local]) => local), [resources]);
  const schema = useMemo(() => buildSchema(tables), [tables]);
  const owner = summary ? ownerOf(summary) : null;
  const filename = owner ? `${dbName}_${owner}.db` : null;
  const local = useLocalDatabase(open, schema, filename);
  const database = local.status === 'ready' ? local.database : null;
  const value = useMemo(
    () => (database ? { database, localByPath: new Map(resources) } : null),
    [database, resources],
  );
  if (local.status === 'locked') {
    // El archivo se conserva: la persona ve por qué no están sus datos.
    return (
      <ErrorState
        message={t(local.reason === 'missingKey' ? 'sync.missingKey' : 'sync.openFailed')}
        testID="sync-locked"
        title={t('sync.lockedTitle')}
      />
    );
  }
  if (!value || !owner) {
    return null;
  }
  return (
    <SyncContext.Provider value={value}>
      {children}
      <Connected
        database={value.database}
        onLocalChange={onLocalChange}
        owner={owner}
        schema={schema}
        tables={tables}
      />
    </SyncContext.Provider>
  );
}

/** La base local y cómo guarda el recurso de esa ruta, si vive en el dispositivo. */
export function useLocalSource(
  path: string,
): { database: CommonPowerSyncDatabase; local: LocalTable } | null {
  const context = useContext(SyncContext);
  const local = context?.localByPath.get(path);
  return context && local ? { database: context.database, local } : null;
}

const NO_SUBSCRIPTION = () => () => undefined;
const NO_STATUS = () => null;

/** Estado de la sincronización, o `null` fuera de una sesión. */
export function useSyncStatus(): SyncStatus | null {
  const database = useContext(SyncContext)?.database;
  const subscribe = useMemo(
    () =>
      database
        ? (changed: () => void) => database.registerListener({ statusChanged: changed })
        : NO_SUBSCRIPTION,
    [database],
  );
  const snapshot = useMemo(() => (database ? () => database.currentStatus : NO_STATUS), [database]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * Avisa una vez por cada pérdida de conexión, con el diálogo genérico. Quien
 * nunca se conectó no recibe el aviso: la app abrió sin conexión y ya lo sabe.
 */
function ConnectionLostNotice({ database }: { database: CommonPowerSyncDatabase }) {
  const wasConnected = useRef(false);
  const [visible, setVisible] = useState(false);

  useEffect(
    () =>
      database.registerListener({
        statusChanged: ({ connected }) => {
          if (connected) {
            wasConnected.current = true;
            setVisible(false);
          } else if (wasConnected.current) {
            wasConnected.current = false;
            setVisible(true);
          }
        },
      }),
    [database],
  );

  return (
    <ConfirmDialog
      confirmLabel={t('sync.offlineConfirm')}
      message={t('sync.offlineMessage')}
      onConfirm={() => setVisible(false)}
      testID="sync-offline-notice"
      title={t('sync.offlineTitle')}
      visible={visible}
    />
  );
}
