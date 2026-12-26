import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { t } from '@/core/i18n';
import { createSignedInStore, renderWithApp } from '@/core/testing';
import { Button, Text } from '@/ui';

import { keepRejection } from './keptRejections';
import type { LeaveKind } from './LeaveGuard';
import { LeaveGuardProvider, useLeaveGuard } from './LeaveGuard';
import { SyncProvider } from './SyncProvider';
import { TestDatabase } from './testDatabase';
import type { LocalTable } from './types';

// La pregunta antes de dejar una base con pendientes: al cerrar sesión o al
// cambiar de negocio. Nunca ofrece descartarlos.

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};
const SALES: LocalTable = {
  table: 'ope_venta',
  fields: { expected_total: { column: 'total', type: 'text' } },
  keepsRejections: true,
};
const TABLES = [BRANDS, SALES];
const TOKEN = { token: 't', expires_at: '2026-12-18T12:15:00Z', endpoint: 'http://ps.test' };

const LEAVE = 'Irse';
const DIALOG = 'sync-leave-dialog';
const SYNC_AND_LEAVE = 'Sincronizar y salir';
const LEAVE_PENDING = 'Salir y dejar pendientes en este dispositivo';
const CANCEL = 'Cancelar';

let nextEntry = 1;

function change(): CrudEntry[] {
  const clientId = nextEntry;
  nextEntry += 1;
  return [
    {
      table: 'ope_marca',
      id: `marca-${clientId}`,
      op: UpdateType.PUT,
      opData: { nombre: 'Norma', id_estatus_fk: 1 },
      clientId,
    } as unknown as CrudEntry,
  ];
}

function Leaver({ kind, proceed }: { kind: LeaveKind; proceed: () => void }) {
  const leave = useLeaveGuard();
  return <Button label={LEAVE} onPress={() => leave(kind, proceed)} />;
}

/** La app con su base abierta, y un botón que quiere salir o cambiar de negocio. */
async function renderGuard(db: TestDatabase | null, kind: LeaveKind = 'signOut') {
  const proceed = jest.fn();
  const { store } = await createSignedInStore([], { 'POST /sync/token/': () => ({ body: TOKEN }) });
  await renderWithApp(
    <LeaveGuardProvider>
      <Leaver kind={kind} proceed={proceed} />
      {db ? (
        <SyncProvider
          dbName="prueba"
          onLocalChange={jest.fn()}
          open={() => db.opened()}
          resources={[
            ['/brands/', BRANDS],
            ['ope_venta', SALES],
          ]}
        >
          <Text>base lista</Text>
        </SyncProvider>
      ) : null}
    </LeaveGuardProvider>,
    store,
  );
  if (db) {
    await screen.findByText('base lista');
  }
  return proceed;
}

const button = (name: string) => screen.getByRole('button', { name });

describe('la pregunta antes de dejar una base con pendientes', () => {
  it('sin el proveedor no pregunta nada', async () => {
    const proceed = jest.fn();
    const { store } = await createSignedInStore([]);
    await renderWithApp(<Leaver kind="signOut" proceed={proceed} />, store);

    await fireEvent.press(button(LEAVE));

    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it('sin una base abierta sigue de inmediato', async () => {
    const proceed = await renderGuard(null);

    await fireEvent.press(button(LEAVE));

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(DIALOG)).toBeNull();
  });

  it('sin pendientes sigue sin preguntar', async () => {
    const proceed = await renderGuard(new TestDatabase(TABLES));

    await fireEvent.press(button(LEAVE));

    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId(DIALOG)).toBeNull();
  });

  it('al salir con pendientes dice cuántos hay y ofrece sincronizar, dejarlos o cancelar: nunca descartarlos', async () => {
    const db = new TestDatabase(TABLES);
    // Un guardado con dos filas cuenta como un cambio.
    db.enqueue([...change(), ...change()]);
    db.enqueue(change());
    const proceed = await renderGuard(db);

    await fireEvent.press(button(LEAVE));

    expect(await screen.findByTestId(DIALOG)).toBeOnTheScreen();
    expect(screen.getByText(t('sync.leave.signOutMessage', { count: 2 }))).toBeOnTheScreen();
    expect(button(SYNC_AND_LEAVE)).toBeOnTheScreen();
    expect(button(LEAVE_PENDING)).toBeOnTheScreen();
    expect(button(CANCEL)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /descartar|borrar|eliminar/i })).toBeNull();
    expect(proceed).not.toHaveBeenCalled();
  });

  it('«Cancelar» cierra la pregunta y no sale', async () => {
    const db = new TestDatabase(TABLES);
    db.enqueue(change());
    const proceed = await renderGuard(db);
    await fireEvent.press(button(LEAVE));
    await screen.findByTestId(DIALOG);

    await fireEvent.press(button(CANCEL));

    expect(screen.queryByTestId(DIALOG)).toBeNull();
    expect(proceed).not.toHaveBeenCalled();
    expect(db.queued).toHaveLength(1);
  });

  it('«Salir y dejar pendientes en este dispositivo» sale sin tocar la cola', async () => {
    const db = new TestDatabase(TABLES);
    db.enqueue(change());
    const proceed = await renderGuard(db);
    await fireEvent.press(button(LEAVE));
    await screen.findByTestId(DIALOG);

    await fireEvent.press(button(LEAVE_PENDING));

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(DIALOG)).toBeNull();
    expect(db.queued).toHaveLength(1);
  });

  it('«Sincronizar y salir» sin conexión dice que no se puede y no sale', async () => {
    const db = new TestDatabase(TABLES);
    db.enqueue(change());
    const proceed = await renderGuard(db);
    await fireEvent.press(button(LEAVE));
    await screen.findByTestId(DIALOG);

    await fireEvent.press(button(SYNC_AND_LEAVE));

    expect(await screen.findByText(t('sync.leave.offline'))).toBeOnTheScreen();
    expect(proceed).not.toHaveBeenCalled();
    expect(db.queued).toHaveLength(1);
  });

  it('«Sincronizar y salir» con conexión espera a que la cola suba y entonces sale', async () => {
    const db = new TestDatabase(TABLES);
    db.enqueue(change());
    const proceed = await renderGuard(db);
    db.emitStatus({ connected: true });
    await fireEvent.press(button(LEAVE));
    await screen.findByTestId(DIALOG);

    await fireEvent.press(button(SYNC_AND_LEAVE));
    // Mientras no sube, no sale ni deja elegir otra cosa.
    expect(proceed).not.toHaveBeenCalled();
    expect(button(LEAVE_PENDING)).toBeDisabled();
    await db.queued[0]?.complete();

    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(1), { timeout: 3000 });
    await waitFor(() => expect(screen.queryByTestId(DIALOG)).toBeNull());
  });

  it('si después de sincronizar queda un rechazo sin atender, lo dice y no sale', async () => {
    const db = new TestDatabase(TABLES);
    await keepRejection(db.powerSync, SALES, {
      table: 'ope_venta',
      id: 'venta-1',
      code: 'total_distinto',
      message: 'El total cambió.',
    });
    const proceed = await renderGuard(db);
    db.emitStatus({ connected: true });
    await fireEvent.press(button(LEAVE));
    expect(await screen.findByText(t('sync.leave.signOutMessage', { count: 1 }))).toBeOnTheScreen();

    await fireEvent.press(button(SYNC_AND_LEAVE));

    expect(await screen.findByText(t('sync.leave.stillPending'))).toBeOnTheScreen();
    expect(proceed).not.toHaveBeenCalled();
    // Dejarlo guardado sigue siendo posible.
    await fireEvent.press(button(LEAVE_PENDING));
    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it('al cambiar de negocio pregunta con sus propias opciones', async () => {
    const db = new TestDatabase(TABLES);
    db.enqueue(change());
    const proceed = await renderGuard(db, 'switch');

    await fireEvent.press(button(LEAVE));

    expect(await screen.findByText(t('sync.leave.switchMessage', { count: 1 }))).toBeOnTheScreen();
    expect(button('Sincronizar antes')).toBeOnTheScreen();
    expect(button(CANCEL)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /descartar|borrar|eliminar/i })).toBeNull();
    await fireEvent.press(button('Cambiar de todos modos'));
    expect(proceed).toHaveBeenCalledTimes(1);
  });
});
