import type { CommonPowerSyncDatabase } from '@powersync/common';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { t } from '@/core/i18n';
import { Banner, Button, Modal, Stack, Text } from '@/ui';

import { pendingWork } from './keptRejections';
import type { LocalTable } from './types';
import { pendingSaves } from './upload';

/**
 * Lo que se pregunta antes de dejar una base con pendientes (ADR 0005 de
 * companion-api, decisión del 2026-12-24). Nunca se ofrece descartarlos: se
 * suben ahora o se quedan guardados en el dispositivo hasta que su dueño vuelva.
 */

/** Salir de la sesión o pasar a otro negocio. */
export type LeaveKind = 'signOut' | 'switch';

/** Cuánto se espera a que la cola termine de subir antes de volver a preguntar. */
const UPLOAD_WAIT_MS = 20_000;
const UPLOAD_POLL_MS = 250;

interface Guarded {
  database: CommonPowerSyncDatabase;
  tables: readonly LocalTable[];
}

interface LeaveGuardValue {
  /** Anota la base abierta de la sesión; devuelve cómo retirarla. */
  register: (guarded: Guarded) => () => void;
  request: (kind: LeaveKind, proceed: () => void) => void;
}

const LeaveGuardContext = createContext<LeaveGuardValue | null>(null);

/** Lo que se pregunta en cada caso, con cuántos pendientes hay. */
function textsOf(kind: LeaveKind, count: number) {
  return kind === 'signOut'
    ? {
        title: t('sync.leave.signOutTitle'),
        message: t('sync.leave.signOutMessage', { count }),
        sync: t('sync.leave.signOutSync'),
        leave: t('sync.leave.signOutLeave'),
      }
    : {
        title: t('sync.leave.switchTitle'),
        message: t('sync.leave.switchMessage', { count }),
        sync: t('sync.leave.switchSync'),
        leave: t('sync.leave.switchLeave'),
      };
}

/** Espera a que la cola quede vacía. PowerSync la sube solo mientras hay conexión. */
async function waitForUpload(database: CommonPowerSyncDatabase): Promise<void> {
  const deadline = Date.now() + UPLOAD_WAIT_MS;
  while ((await pendingSaves(database)) > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, UPLOAD_POLL_MS));
  }
}

interface Asking extends Guarded {
  kind: LeaveKind;
  proceed: () => void;
  count: number;
}

interface LeaveDialogProps {
  asking: Asking;
  onClose: () => void;
}

function LeaveDialog({ asking, onClose }: LeaveDialogProps) {
  const { kind, database, tables, proceed } = asking;
  const [count, setCount] = useState(asking.count);
  const [syncing, setSyncing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const leave = () => {
    onClose();
    proceed();
  };

  const sync = async () => {
    if (!database.currentStatus.connected) {
      setNote(t('sync.leave.offline'));
      return;
    }
    setSyncing(true);
    setNote(null);
    try {
      await waitForUpload(database);
      const left = await pendingWork(database, tables);
      if (!open.current) {
        return;
      }
      if (left === 0) {
        leave();
        return;
      }
      setCount(left);
      setNote(t('sync.leave.stillPending'));
    } catch {
      // La base se cerró mientras se esperaba: la sesión ya cambió por otro lado.
    } finally {
      if (open.current) {
        setSyncing(false);
      }
    }
  };

  const texts = textsOf(kind, count);
  return (
    <Modal
      footer={
        <Stack gap="sm" grow>
          <Button label={texts.sync} loading={syncing} onPress={() => void sync()} />
          <Button disabled={syncing} label={texts.leave} onPress={leave} variant="secondary" />
          <Button disabled={syncing} label={t('common.cancel')} onPress={onClose} variant="ghost" />
        </Stack>
      }
      onClose={syncing ? undefined : onClose}
      size="sm"
      testID="sync-leave-dialog"
      title={texts.title}
      visible
    >
      <Stack gap="md">
        <Text>{texts.message}</Text>
        {note ? <Banner message={note} tone="warning" /> : null}
      </Stack>
    </Modal>
  );
}

/**
 * Va por encima del marco de la app, para que también lo alcance el botón de
 * cerrar sesión. `SyncProvider` le dice cuál es la base abierta.
 */
export function LeaveGuardProvider({ children }: { children: ReactNode }) {
  const guarded = useRef<Guarded | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const register = useCallback((mine: Guarded) => {
    guarded.current = mine;
    return () => {
      if (guarded.current === mine) {
        guarded.current = null;
      }
    };
  }, []);
  const request = useCallback((kind: LeaveKind, proceed: () => void) => {
    const current = guarded.current;
    if (!current) {
      // Sin una base lista no hay nada que contar ni que conservar.
      proceed();
      return;
    }
    void pendingWork(current.database, current.tables).then(
      (count) => (count > 0 ? setAsking({ ...current, kind, proceed, count }) : proceed()),
      // Si la base no se pudo leer, no se retiene a la persona.
      () => proceed(),
    );
  }, []);
  const value = useMemo(() => ({ register, request }), [register, request]);
  return (
    <LeaveGuardContext.Provider value={value}>
      {children}
      {asking ? <LeaveDialog asking={asking} onClose={() => setAsking(null)} /> : null}
    </LeaveGuardContext.Provider>
  );
}

/**
 * Para salir de la sesión o cambiar de negocio: si la base tiene pendientes,
 * pregunta antes; si no, sigue de inmediato. Sin proveedor no pregunta nada.
 */
export function useLeaveGuard(): (kind: LeaveKind, proceed: () => void) => void {
  const guard = useContext(LeaveGuardContext);
  return useCallback(
    (kind, proceed) => (guard ? guard.request(kind, proceed) : proceed()),
    [guard],
  );
}

/** `SyncProvider` anota aquí la base que entrega a las pantallas, mientras la entrega. */
export function useGuardedDatabase(
  database: CommonPowerSyncDatabase | null,
  tables: readonly LocalTable[],
): void {
  const register = useContext(LeaveGuardContext)?.register;
  useEffect(
    () => (register && database ? register({ database, tables }) : undefined),
    [register, database, tables],
  );
}
