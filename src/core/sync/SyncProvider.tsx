import type { CommonPowerSyncDatabase, Schema, SyncStatus } from '@powersync/common';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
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
import type { TranslationKey } from '@/core/i18n';
import { ConfirmDialog, ErrorState, LoadingState, useToast } from '@/ui';

import { ApiAuthenticator } from './authenticator';
import { openDatabase } from './database';
import type { EncryptedTarget, LockReason, OpenDatabase, OpenedDatabase } from './database.types';
import { keepRejection, pendingWork } from './keptRejections';
import { useGuardedDatabase } from './LeaveGuard';
import { buildSchema } from './schema';
import type { MoveOutcome, RecordedRejection } from './transition';
import {
  confirmRejections,
  moveToEncrypted,
  recordRejection,
  unconfirmedRejections,
} from './transition';
import type { LocalTable, RejectedChange } from './types';
import { UNVERIFIED_VERSION, uploadPending } from './upload';

/** Si al abrir no hay conexión, cada cuánto se vuelve a intentar. */
const RECONNECT_DELAY_MS = 10_000;
/** Junta los cambios locales seguidos antes de refrescar las pantallas. */
const CHANGE_THROTTLE_MS = 300;
const REJECTION_TOAST_MS = 8000;
const KEPT_ON_SIGN_OUT_TOAST_MS = 10_000;
const VERSION_CONFLICT = 'conflicto_version';

/** Qué se le dice a la persona cuando su base no se entrega. El archivo siempre se conserva. */
const LOCKED_MESSAGE = {
  missingKey: 'sync.missingKey',
  failed: 'sync.openFailed',
  ambiguous: 'sync.ambiguous',
  unmarked: 'sync.unmarked',
} as const satisfies Record<LockReason, TranslationKey>;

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
 * Suelta la base al desmontar. Si la sesión solo cambió de negocio (o se recargó
 * el código), la cierra y conserva su cola hasta que su dueño vuelva. Si la
 * sesión terminó, porque la persona salió o porque venció o se revocó:
 * - con pendientes (guardados sin subir o rechazos sin atender), la cierra y la
 *   conserva, y avisa cuántos quedaron. Nunca se descartan: suben cuando esa
 *   cuenta vuelve a entrar. Vale igual en claro y cifrada, que conserva su llave;
 * - sin pendientes y en claro, borra los datos: no queda nada del negocio;
 * - sin pendientes y cifrada, borra los datos, el archivo y su llave.
 */
async function release(
  { database, remove }: ReadyDatabase,
  tables: readonly LocalTable[],
  signedOut: boolean,
  onKept: (pending: number, encrypted: boolean) => void,
): Promise<void> {
  if (!signedOut) {
    await database.close();
    return;
  }
  // Antes de contar se desconecta: `disconnect()` espera al envío que viaja, y lo
  // que ese envío alcanzó a subir ya no es un pendiente. Si no se puede contar,
  // tampoco se borra: la base se queda como está.
  await database.disconnect();
  const pending = await pendingWork(database, tables);
  if (pending > 0) {
    await database.close();
    onKept(pending, remove !== undefined);
    return;
  }
  if (!remove) {
    await database.disconnectAndClear().finally(() => database.close());
    return;
  }
  await database.disconnectAndClear();
  await database.close();
  await remove();
}

const FAILED_TO_OPEN: OpenedDatabase = { status: 'locked', reason: 'failed' };

/**
 * Lo que una ejecución de la app sabe de cómo se soltaron sus bases, por archivo.
 * Va con la función que las abre, que en la app es una sola mientras corre su
 * JavaScript. No va en el componente, que se desmonta al cerrar sesión, ni con el
 * almacén de sesión: Android puede recrear la pantalla, y con ella el almacén, sin
 * reiniciar el JavaScript, y la base anterior puede seguir soltándose.
 */
interface Releases {
  /**
   * La liberación en curso. Nadie espera a `release` al cerrar sesión, y puede
   * tardar: `disconnect()` no regresa mientras un envío viaja. Si la misma persona
   * vuelve a entrar antes, su base se abre cuando termina; si no, la limpieza
   * anterior vaciaría el archivo que la sesión nueva ya está usando.
   *
   * Incluye el paso a cifrada que esa apertura haya empezado: cancelarlo no lo
   * termina, y al acabar descarta la base cifrada con el nombre que la apertura
   * siguiente volvería a usar.
   */
  pending: Map<string, Promise<void>>;
  /**
   * Los archivos cuya liberación falló. No se sabe cómo quedaron: no se vuelven a
   * abrir en esta ejecución y se conservan como están.
   */
  failed: Set<string>;
}

const releasesByOpener = new WeakMap<OpenDatabase, Releases>();

function releasesOf(open: OpenDatabase): Releases {
  const known = releasesByOpener.get(open);
  if (known) {
    return known;
  }
  const releases: Releases = { pending: new Map(), failed: new Set() };
  releasesByOpener.set(open, releases);
  return releases;
}

type LocalDatabaseState =
  | {
      status: 'ready';
      database: CommonPowerSyncDatabase;
      /** Solo una base en claro que puede pasar a cifrada lo trae. */
      transition?: EncryptedTarget;
      /** Suelta esta base y abre de nuevo la de la sesión. */
      reopen: () => void;
      /**
       * Anota un trabajo que usa los archivos de esta base además de ella: soltarla
       * no termina hasta que acabe, y si falla, tampoco se da por suelta.
       */
      holdUntil: (work: Promise<unknown>) => void;
    }
  | { status: 'locked'; reason: LockReason }
  | { status: 'opening' };

interface Opened {
  filename: string;
  attempt: number;
  result: OpenedDatabase;
  holdUntil: (work: Promise<unknown>) => void;
}

/** Abre la base de la sesión y la entrega cuando está lista; ver `release` para el cierre. */
function useLocalDatabase(
  open: OpenDatabase,
  schema: Schema,
  tables: readonly LocalTable[],
  filename: string | null,
): LocalDatabaseState {
  const store = useSessionStore();
  const { showToast } = useToast();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reopen = useCallback(() => setAttempt((current) => current + 1), []);
  const onKept = useEffectEvent((pending: number, encrypted: boolean) => {
    // La pantalla de acceso lo deja a la vista: quien entre después sabe que hay algo guardado.
    store.reportKeptChanges(pending);
    if (encrypted) {
      showToast({
        tone: 'warning',
        durationMs: KEPT_ON_SIGN_OUT_TOAST_MS,
        message: t('sync.keptOnSignOut', { count: pending }),
      });
    }
  });
  useEffect(() => {
    if (!filename) {
      return undefined;
    }
    const releases = releasesOf(open);
    const previous = releases.pending.get(filename);
    // Se revisa con la liberación anterior ya terminada: es la que puede fallar.
    const openReleased = async () =>
      releases.failed.has(filename) ? FAILED_TO_OPEN : open(schema, filename);
    const opening = (previous ? previous.then(openReleased) : openReleased()).catch(
      () => FAILED_TO_OPEN,
    );
    const working: Promise<unknown>[] = [];
    const holdUntil = (work: Promise<unknown>) => void working.push(work);
    let active = true;
    void opening.then((result) => {
      if (active) {
        setOpened({ filename, attempt, result, holdUntil });
      }
    });
    return () => {
      active = false;
      const signedOut = store.getState().status === 'signedOut';
      const released = opening.then(async (result) => {
        if (result.status !== 'ready') {
          return;
        }
        // La base se suelta ya, sin esperar a ese trabajo; lo que espera a los dos
        // es la apertura siguiente. Ninguno de los dos espera a esa apertura.
        const ended = await Promise.allSettled([
          release(result, tables, signedOut, (pending, encrypted) => onKept(pending, encrypted)),
          ...working,
        ]);
        if (ended.some(({ status }) => status === 'rejected')) {
          releases.failed.add(filename);
        }
      });
      releases.pending.set(filename, released);
      void released.then(() => {
        if (releases.pending.get(filename) === released) {
          releases.pending.delete(filename);
        }
      });
    };
  }, [open, schema, tables, filename, store, attempt]);
  // En cuanto la sesión cambia de dueño, la base anterior deja de entregarse,
  // aunque la nueva todavía no termine de abrir. Lo mismo al abrir de nuevo.
  const current = opened?.filename === filename && opened.attempt === attempt ? opened : null;
  if (!current) {
    return { status: 'opening' };
  }
  const { result, holdUntil } = current;
  if (result.status === 'locked') {
    return result;
  }
  return result.database.closed
    ? { status: 'opening' }
    : {
        status: 'ready',
        database: result.database,
        transition: result.transition,
        reopen,
        holdUntil,
      };
}

interface ConnectionOptions {
  /** Quedó una constancia en una tabla que no pasa por la cola: las pantallas la vuelven a leer. */
  onKept: () => void;
  /**
   * Anota cada rechazo en la base antes de dar su transacción por atendida, y
   * avisa cuando quedó anotado. Sin él, el rechazo solo deja un aviso pasajero.
   */
  onRecorded?: () => void;
  /** No se pudo conectar: se sigue con lo local y se reintenta. */
  onFailed?: () => void;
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
  { onKept, onRecorded, onFailed }: ConnectionOptions,
) {
  const api = useApi();
  const store = useSessionStore();
  const { showToast } = useToast();
  const onRejected = useEffectEvent(async (change: RejectedChange) => {
    const local = tables.find((table) => table.table === change.table);
    if (local?.keepsRejections) {
      // Queda escrito antes de dar la transacción por atendida: `uploadPending` espera.
      if (await keepRejection(database, local, change)) {
        showToast({
          tone: 'warning',
          durationMs: REJECTION_TOAST_MS,
          message: t('sync.keptRejection'),
          // Arriba: quien vende está en Productos, y abajo taparía la barra del carrito.
          placement: 'top',
        });
      }
      onKept();
      return;
    }
    if (onRecorded) {
      await recordRejection(database, change);
      onRecorded();
      return;
    }
    showToast({
      tone: 'warning',
      durationMs: REJECTION_TOAST_MS,
      message: rejectionMessage(change),
    });
  });
  const failed = useEffectEvent(() => onFailed?.());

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
          failed();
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

interface ConnectedProps extends Omit<ConnectionOptions, 'onKept'> {
  database: CommonPowerSyncDatabase;
  owner: string;
  schema: Schema;
  tables: readonly LocalTable[];
  /** El paso a la base cifrada está en curso: desconecta a propósito. */
  isMoving: boolean;
  onLocalChange: () => void;
}

/** Lo que solo corre con la base ya abierta. */
function Connected({
  database,
  owner,
  schema,
  tables,
  isMoving,
  onLocalChange,
  ...options
}: ConnectedProps) {
  useConnection(database, tables, owner, { ...options, onKept: onLocalChange });
  useLocalChanges(database, schema, onLocalChange);
  return <ConnectionLostNotice database={database} muted={isMoving} />;
}

interface MoveProps {
  database: CommonPowerSyncDatabase;
  target: EncryptedTarget;
  /** El nombre del archivo en claro: de quién es la base. */
  filename: string;
  owner: string;
  tables: readonly LocalTable[];
  /** La base en claro no pudo conectarse: el paso queda para otra apertura. */
  offline: boolean;
  /** Quien suelta la base en claro espera también a que el paso termine. */
  holdUntil: (work: Promise<unknown>) => void;
  onDone: (outcome: MoveOutcome) => void;
}

/**
 * Corre el paso de la base en claro a la cifrada mientras las pantallas esperan
 * (ADR 0005). La base cifrada se conecta en el modo de peticiones, con la misma
 * revisión de dueño que la subida: con otra sesión no pide token ni baja nada.
 */
function MoveToEncrypted({
  database,
  target,
  filename,
  owner,
  tables,
  offline,
  holdUntil,
  onDone,
}: MoveProps) {
  const api = useApi();
  const store = useSessionStore();
  const cancel = useRef<AbortController | null>(null);
  const start = useEffectEvent((signal: AbortSignal) => {
    const ownsSession = () => isOwnedBy(store.getState(), owner);
    const moving = moveToEncrypted({
      plain: database,
      target,
      owner: filename,
      tables,
      ownsSession,
      signal,
      connect: async (encrypted) => {
        const authenticator = new ApiAuthenticator(api, ownsSession);
        const { endpoint } = await authenticator.token();
        await encrypted.connect({
          powerSyncEndpoint: endpoint,
          authenticator,
          checkpointMode: 'requests',
          // Su cola está vacía y nadie escribe en ella: no tiene qué avisar.
          upload: ({ database: connected }) =>
            uploadPending(connected, api, tables, () => undefined, ownsSession),
        });
      },
    });
    holdUntil(moving);
    return moving;
  });
  const done = useEffectEvent(onDone);

  useEffect(() => {
    const controller = new AbortController();
    cancel.current = controller;
    let mounted = true;
    void start(controller.signal)
      // No pudo retirar la base cifrada a medias. Las pantallas siguen con la base
      // en claro, como en cualquier cancelación; el archivo queda anotado al soltarla.
      .catch((): MoveOutcome => 'reconnect')
      .then((outcome) => {
        if (mounted) {
          done(outcome);
        }
      });
    return () => {
      mounted = false;
      controller.abort();
    };
  }, [database, target]);

  useEffect(() => {
    if (offline) {
      cancel.current?.abort();
    }
  }, [offline]);

  return <LoadingState label={t('sync.encrypting')} testID="sync-encrypting" />;
}

/**
 * Los rechazos anotados que la persona todavía no confirma. Mientras queden, la
 * base en claro no pasa a cifrada: al retirarla se perdería su constancia.
 */
function RejectionsNotice({
  database,
  recorded,
}: {
  database: CommonPowerSyncDatabase;
  recorded: number;
}) {
  const [pending, setPending] = useState<readonly RecordedRejection[]>([]);

  useEffect(() => {
    let active = true;
    void unconfirmedRejections(database)
      .then((found) => (active ? setPending(found) : undefined))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [database, recorded]);

  const confirm = () => {
    const notes = pending.map(({ note }) => note);
    setPending([]);
    void confirmRejections(database, notes).catch(() => undefined);
  };

  return (
    <ConfirmDialog
      confirmLabel={t('sync.rejectedConfirm')}
      message={[...new Set(pending.map(rejectionMessage))].join('\n\n')}
      onConfirm={confirm}
      testID="sync-rejections-notice"
      title={t('sync.rejectedTitle')}
      visible={pending.length > 0}
    />
  );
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
  const local = useLocalDatabase(open, schema, tables, filename);
  const ready = local.status === 'ready' ? local : null;
  const database = ready?.database ?? null;
  useGuardedDatabase(database, tables);
  const value = useMemo(
    () => (database ? { database, localByPath: new Map(resources) } : null),
    [database, resources],
  );
  // El paso a la base cifrada se intenta una vez por apertura de cada base.
  const [settled, setSettled] = useState<CommonPowerSyncDatabase | null>(null);
  const [offline, setOffline] = useState<CommonPowerSyncDatabase | null>(null);
  const [connection, setConnection] = useState(0);
  const [recorded, setRecorded] = useState(0);
  if (local.status === 'locked') {
    // El archivo se conserva: la persona ve por qué no están sus datos.
    return (
      <ErrorState
        message={t(LOCKED_MESSAGE[local.reason])}
        testID="sync-locked"
        title={t('sync.lockedTitle')}
      />
    );
  }
  if (!value || !ready || !owner || !filename) {
    return null;
  }
  const target = ready.transition;
  const isMoving = target !== undefined && settled !== value.database;
  const onMoved = (outcome: MoveOutcome) => {
    if (outcome === 'switched') {
      ready.reopen();
      return;
    }
    if (outcome === 'reconnect') {
      // `Connected` se monta de nuevo y vuelve a conectar la misma base.
      setConnection((current) => current + 1);
    }
    setSettled(value.database);
  };
  return (
    <SyncContext.Provider value={value}>
      {/* Mientras dura el paso nadie escribe: las pantallas todavía no existen. */}
      {isMoving ? (
        <MoveToEncrypted
          database={value.database}
          filename={filename}
          holdUntil={ready.holdUntil}
          offline={offline === value.database}
          onDone={onMoved}
          owner={owner}
          tables={tables}
          target={target}
        />
      ) : (
        children
      )}
      <Connected
        database={value.database}
        isMoving={isMoving}
        key={connection}
        onFailed={target ? () => setOffline(value.database) : undefined}
        onLocalChange={onLocalChange}
        onRecorded={target ? () => setRecorded((current) => current + 1) : undefined}
        owner={owner}
        schema={schema}
        tables={tables}
      />
      {target && !isMoving ? (
        <RejectionsNotice database={value.database} recorded={recorded} />
      ) : null}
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
 * Con `muted` calla: el paso a la base cifrada desconecta a propósito, y al
 * terminar vuelve a montar la conexión o cambia de base. Una pérdida real que
 * siga en pie cuando el paso se deja para después sí se avisa.
 */
function ConnectionLostNotice({
  database,
  muted,
}: {
  database: CommonPowerSyncDatabase;
  muted: boolean;
}) {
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
      visible={visible && !muted}
    />
  );
}
