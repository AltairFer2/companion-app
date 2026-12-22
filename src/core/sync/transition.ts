import type { CommonPowerSyncDatabase } from '@powersync/common';

import type { EncryptedTarget, LockReason, TransitionMark } from './database.types';
import type { DatabaseFile } from './databaseKey';
import { STATUS_ACTIVE, STATUS_COLUMN, VERSION_COLUMN } from './rows';
import { REJECTED_TABLE, TRANSITION_TABLE } from './schema';
import type { LocalTable, RejectedChange } from './types';
import type { AcceptedVersion } from './upload';
import { acceptedVersions, pendingSaves } from './upload';

/**
 * El paso de la base en claro de una persona a una cifrada, sin perder su cola
 * (ADR 0005 de companion-api). La base cifrada es otro archivo: baja sus datos
 * por su cuenta y solo reemplaza a la base en claro cuando esta ya subió todo.
 */

/** Cada cuánto se revisa si lo que se espera ya ocurrió. */
const POLL_MS = 250;
/**
 * Cuánto se espera sin ver avance antes de cancelar el paso. Es el plazo con
 * que el SDK da por caída una petición al servicio. Vencerlo nunca adelanta el
 * paso: solo lo deja para otra apertura.
 */
export const INACTIVITY_LIMIT_MS = 30_000;

/** Qué base se entrega: la de siempre, la cifrada que nació del paso, o ninguna. */
export type DatabaseChoice =
  | { use: 'original'; discardTarget: boolean }
  | { use: 'target'; removePlain: boolean }
  | { use: 'none'; reason: Extract<LockReason, 'ambiguous' | 'unmarked'> };

/**
 * Decide con la marca y con lo que hay en los dos archivos. La marca manda: el
 * contenido de las bases no dice cuál recibió la última escritura.
 * - `cifrada`: la base cifrada es la vigente y lo que quede en claro se retira.
 * - `preparando`: la base cifrada nunca fue la vigente; se descarta.
 * - Sin marca y sin base cifrada: todo sigue como antes del paso.
 * - Sin marca y con base cifrada: no se entrega ninguna y nada se borra.
 */
export function chooseDatabase(
  mark: TransitionMark | null,
  plain: DatabaseFile,
  target: DatabaseFile,
): DatabaseChoice {
  if (mark === 'cifrada') {
    // Una base que nació cifrada con el nombre de siempre no sale de este paso.
    return plain === 'encrypted'
      ? { use: 'none', reason: 'ambiguous' }
      : { use: 'target', removePlain: plain === 'plain' };
  }
  if (mark === 'preparando') {
    return { use: 'original', discardTarget: true };
  }
  if (target === 'absent') {
    return { use: 'original', discardTarget: false };
  }
  return { use: 'none', reason: plain === 'absent' ? 'unmarked' : 'ambiguous' };
}

/** Un rechazo anotado en el dispositivo, con el id de su anotación. */
export interface RecordedRejection extends RejectedChange {
  note: string;
}

/** Anota un rechazo en la base, para que no dependa de un aviso pasajero. */
export async function recordRejection(
  database: CommonPowerSyncDatabase,
  { table, id, code, message }: RejectedChange,
): Promise<void> {
  await database.execute(
    `INSERT INTO "${REJECTED_TABLE}" (id, tabla, registro, codigo, mensaje) VALUES (uuid(), ?, ?, ?, ?)`,
    [table, id, code, message],
  );
}

/** Los rechazos que la persona todavía no confirma haber visto. */
export function unconfirmedRejections(
  database: CommonPowerSyncDatabase,
): Promise<RecordedRejection[]> {
  return database.getAll<RecordedRejection>(
    `SELECT id AS note, tabla AS "table", registro AS id, codigo AS code, mensaje AS message FROM "${REJECTED_TABLE}"`,
  );
}

export async function confirmRejections(
  database: CommonPowerSyncDatabase,
  notes: readonly string[],
): Promise<void> {
  for (const note of notes) {
    await database.execute(`DELETE FROM "${REJECTED_TABLE}" WHERE id = ?`, [note]);
  }
}

/** La única fila de `TRANSITION_TABLE`. */
const NOTE_ID = 'paso';

/** Si la base cifrada terminó su paso: bajó todo y volvió a abrir con su llave. */
export async function isVerified(database: CommonPowerSyncDatabase): Promise<boolean> {
  const note = await database.getOptional<{ verificada: number }>(
    `SELECT verificada FROM "${TRANSITION_TABLE}" WHERE id = ?`,
    [NOTE_ID],
  );
  return note?.verificada === 1;
}

/**
 * Cómo terminó el paso. Si no pudo cerrar o descartar la base cifrada a medias,
 * no termina: rechaza, y quien lo corre no da por retirado lo que quedó.
 * - `kept`: no empezó; la base en claro sigue abierta y conectada, sin tocar.
 * - `reconnect`: se canceló con la base en claro ya desconectada; hay que
 *   volver a conectarla. La base cifrada, si llegó a existir, se descartó.
 * - `switched`: la base cifrada ya es la vigente y las dos quedaron cerradas;
 *   hay que abrir de nuevo.
 */
export type MoveOutcome = 'kept' | 'reconnect' | 'switched';

export interface MoveContext {
  /** La base en claro, conectada por el flujo de siempre: su cola sube sola. */
  plain: CommonPowerSyncDatabase;
  target: EncryptedTarget;
  /** De quién es la base: el nombre del archivo en claro, con entorno, negocio y persona. */
  owner: string;
  tables: readonly LocalTable[];
  /** Conecta la base cifrada en el modo de peticiones, con la sesión que empezó el paso. */
  connect: (encrypted: CommonPowerSyncDatabase) => Promise<void>;
  ownsSession: () => boolean;
  /** Cancela las esperas: la app dejó de mostrar esta base o no hay conexión. */
  signal: AbortSignal;
}

type Cancellable = Pick<MoveContext, 'ownsSession' | 'signal'>;

function isCancelled({ ownsSession, signal }: Cancellable): boolean {
  return signal.aborted || !ownsSession();
}

/** Corta el paso: quien lo corre descarta la base cifrada y sigue con la de siempre. */
function ensure(holds: boolean): asserts holds {
  if (!holds) {
    throw new Error('El paso a la base cifrada no se completó.');
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });
}

/**
 * Espera a que `done` se cumpla. Se rinde si `progress` deja de cambiar durante
 * el plazo o si el paso se cancela: el plazo es por inactividad, no por duración.
 */
async function reached(
  done: () => boolean | Promise<boolean>,
  progress: () => number | Promise<number>,
  context: Cancellable,
): Promise<boolean> {
  let last = await progress();
  let idleSince = Date.now();
  while (!isCancelled(context)) {
    if (await done()) {
      return true;
    }
    const current = await progress();
    if (current !== last) {
      last = current;
      idleSince = Date.now();
    } else if (Date.now() - idleSince >= INACTIVITY_LIMIT_MS) {
      return false;
    }
    await pause(POLL_MS, context.signal);
  }
  return false;
}

/** Corre `work` con una señal que se cancela con el paso o al vencer el plazo. */
async function limited<T>(
  signal: AbortSignal,
  work: (limit: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = new AbortController();
  const stop = () => limit.abort();
  const timer = setTimeout(stop, INACTIVITY_LIMIT_MS);
  signal.addEventListener('abort', stop);
  try {
    ensure(!signal.aborted);
    return await work(limit.signal);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

/**
 * Paso 1. La cola sube por el flujo de siempre; aquí solo se espera a que la
 * base esté conectada, sin envíos en curso y con la cola vacía. Una cola vacía
 * no demuestra que la API aceptó todo: con rechazos que la persona no ha
 * confirmado, el paso espera a otra apertura.
 */
async function queueUploaded(context: MoveContext): Promise<boolean> {
  const { plain } = context;
  const isIdle = async () => {
    const { connected, dataFlowStatus } = plain.currentStatus;
    return connected && !dataFlowStatus.uploading && (await pendingSaves(plain)) === 0;
  };
  if (!(await reached(isIdle, () => pendingSaves(plain), context))) {
    return false;
  }
  return (await unconfirmedRejections(plain)).length === 0;
}

/** Si `work` terminó antes del plazo. `work` no debe rechazar. */
function within(work: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    void work.then(() => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/**
 * Paso 2. Desconecta la base en claro y vuelve a contar su cola. `disconnect()`
 * espera al envío que esté viajando y no se puede cortar: si tarda más que el
 * plazo, se espera igual, porque mientras no regrese nadie debe escribir, pero
 * el paso ya no sigue en esta apertura.
 */
async function stopped(plain: CommonPowerSyncDatabase): Promise<boolean> {
  const disconnecting = plain.disconnect().catch(() => undefined);
  const inTime = await within(disconnecting, INACTIVITY_LIMIT_MS);
  await disconnecting;
  return inTime && (await pendingSaves(plain)) === 0;
}

/**
 * Lo que la base en claro anotó como aceptado tiene que estar en la cifrada con
 * una versión mayor que la enviada. Un registro que no está cuenta como
 * inactivo: al dispositivo solo baja lo activo.
 */
async function holdsAccepted(
  encrypted: CommonPowerSyncDatabase,
  accepted: readonly AcceptedVersion[],
  tables: readonly LocalTable[],
): Promise<boolean> {
  const known = new Set(tables.map(({ table }) => table));
  for (const { table, id, sent } of accepted.filter((item) => known.has(item.table))) {
    const row = await encrypted.getOptional<{ version: unknown; status: unknown }>(
      `SELECT "${VERSION_COLUMN}" AS version, "${STATUS_COLUMN}" AS status FROM "${table}" WHERE id = ?`,
      [id],
    );
    const isBehind = !(typeof row?.version === 'number' && row.version > sent);
    if (row?.status === STATUS_ACTIVE && isBehind) {
      return false;
    }
  }
  return true;
}

/**
 * Paso 4. La base cifrada baja sus datos; la cola no se copia. Terminar la
 * descarga inicial no prueba que llegó la última escritura aceptada: por eso
 * pide un punto de control posterior y espera a tenerlo aplicado. Solo cuenta
 * una espera resuelta aquí; una interrumpida no se da por buena.
 */
async function download(
  context: MoveContext,
  encrypted: CommonPowerSyncDatabase,
  accepted: readonly AcceptedVersion[],
): Promise<void> {
  await encrypted.execute(
    `INSERT INTO "${TRANSITION_TABLE}" (id, dueno, verificada) VALUES (?, ?, 0)`,
    [NOTE_ID, context.owner],
  );
  await context.connect(encrypted);
  const status = () => encrypted.currentStatus;
  ensure(
    await reached(
      () => status().hasSynced === true,
      () => status().downloadProgress?.downloadedOperations ?? 0,
      context,
    ),
  );
  const request = await encrypted.requestCheckpoint();
  await limited(context.signal, (signal) => request.waitForSync({ signal }));
  ensure(await holdsAccepted(encrypted, accepted, context.tables));
}

/** Paso 5, con la base recién reabierta con su llave: es de quien debe y no trae cola. */
async function verify(encrypted: CommonPowerSyncDatabase, owner: string): Promise<void> {
  const note = await encrypted.getOptional<{ dueno: string }>(
    `SELECT dueno FROM "${TRANSITION_TABLE}" WHERE id = ?`,
    [NOTE_ID],
  );
  ensure(note?.dueno === owner && (await pendingSaves(encrypted)) === 0);
  await encrypted.execute(`UPDATE "${TRANSITION_TABLE}" SET verificada = 1 WHERE id = ?`, [
    NOTE_ID,
  ]);
}

/**
 * Corre el paso completo. Mientras dura, la base en claro no se entrega a las
 * pantallas: nadie escribe. Lo que falle después de desconectarla descarta la
 * base cifrada, que todavía no era la vigente, y deja la base en claro como estaba.
 *
 * La base en claro sigue abierta hasta que la marca dice `cifrada`: así, si la
 * sesión termina a medias, se le aplica la regla de cierre de siempre.
 *
 * Cancelarlo no lo termina: sigue hasta cerrar y descartar la base cifrada, y
 * hasta entonces nadie más debe abrir esos archivos.
 */
export async function moveToEncrypted(context: MoveContext): Promise<MoveOutcome> {
  const { plain, target } = context;
  // Si la base en claro deja de responder (la sesión terminó y se cerró), el
  // paso se cancela igual que si no se cumpliera la condición.
  if (!(await queueUploaded(context).catch(() => false))) {
    return 'kept';
  }
  if (!(await stopped(plain).catch(() => false))) {
    return 'reconnect';
  }
  let encrypted: CommonPowerSyncDatabase | undefined;
  try {
    ensure(!isCancelled(context));
    const accepted = await acceptedVersions(plain);
    encrypted = await target.create();
    await download(context, encrypted, accepted);
    await encrypted.close();
    encrypted = await target.reopen();
    await verify(encrypted, context.owner);
    // Con otra sesión la base cifrada no llega a ser la vigente.
    ensure(!isCancelled(context));
    await target.activate();
  } catch {
    // Sin el cierre confirmado no se descarta: el archivo, su llave y la marca se
    // quedan. Si cerrar o descartar falla, se rechaza.
    await encrypted?.close();
    await target.discard();
    return 'reconnect';
  }
  await Promise.allSettled([plain.close(), encrypted.close()]);
  return 'switched';
}
