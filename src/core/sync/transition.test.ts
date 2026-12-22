import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';

import type { DatabaseFile } from './databaseKey';
import type { TransitionMark } from './database.types';
import { ACCEPTED_TABLE, TRANSITION_TABLE } from './schema';
import { TEST_DB_FILE, TestDatabase, TestDevice } from './testDatabase';
import type { MoveContext } from './transition';
import {
  chooseDatabase,
  confirmRejections,
  INACTIVITY_LIMIT_MS,
  isVerified,
  moveToEncrypted,
  recordRejection,
  unconfirmedRejections,
} from './transition';
import type { LocalTable } from './types';

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};
const BRAND_ID = 'marca-1';
/** Un guardado en la cola, como lo deja PowerSync. */
const SAVE = [
  {
    table: 'ope_marca',
    id: BRAND_ID,
    op: UpdateType.PATCH,
    opData: { id_estatus_fk: 2 },
    clientId: 1,
    metadata: '{"version":3}',
  } as unknown as CrudEntry,
];

const FILES: readonly DatabaseFile[] = ['absent', 'plain', 'encrypted'];
const MARKS: readonly (TransitionMark | null)[] = [null, 'preparando', 'cifrada'];

describe('chooseDatabase', () => {
  it('en cada estado de la marca y de los archivos entrega una base o ninguna', () => {
    const uses = MARKS.flatMap((mark) =>
      FILES.flatMap((plain) => FILES.map((target) => chooseDatabase(mark, plain, target).use)),
    );
    expect(uses).toHaveLength(MARKS.length * FILES.length * FILES.length);
    expect(uses.every((use) => ['original', 'target', 'none'].includes(use))).toBe(true);
  });

  it.each(FILES)('sin marca y sin base cifrada, sigue la base de siempre (%s)', (plain) => {
    expect(chooseDatabase(null, plain, 'absent')).toEqual({
      use: 'original',
      discardTarget: false,
    });
  });

  it.each(FILES)(
    'con la marca «preparando», la base cifrada nunca fue la vigente: se descarta (%s)',
    (target) => {
      expect(chooseDatabase('preparando', 'plain', target)).toEqual({
        use: 'original',
        discardTarget: true,
      });
    },
  );

  it('con la marca «cifrada», la base cifrada es la vigente y lo que queda en claro se retira', () => {
    expect(chooseDatabase('cifrada', 'plain', 'encrypted')).toEqual({
      use: 'target',
      removePlain: true,
    });
    expect(chooseDatabase('cifrada', 'absent', 'encrypted')).toEqual({
      use: 'target',
      removePlain: false,
    });
  });

  it('con la marca «cifrada» y sin su archivo, la base sigue siendo la cifrada: nace de nuevo', () => {
    // Es lo que queda al cerrar sesión con la cola vacía: se borró con su llave.
    expect(chooseDatabase('cifrada', 'absent', 'absent')).toEqual({
      use: 'target',
      removePlain: false,
    });
  });

  it('con la marca «cifrada», una base cifrada con el nombre de siempre no se toca', () => {
    expect(chooseDatabase('cifrada', 'encrypted', 'encrypted')).toEqual({
      use: 'none',
      reason: 'ambiguous',
    });
  });

  describe('marca ausente con la base cifrada presente', () => {
    it.each<DatabaseFile>(['plain', 'encrypted'])(
      'con otra base al lado (%s) el estado es ambiguo: no entrega ninguna',
      (plain) => {
        expect(chooseDatabase(null, plain, 'encrypted')).toEqual({
          use: 'none',
          reason: 'ambiguous',
        });
      },
    );

    it('sola, tampoco se entrega: recuperarla es una decisión de la persona', () => {
      expect(chooseDatabase(null, 'absent', 'encrypted')).toEqual({
        use: 'none',
        reason: 'unmarked',
      });
    });
  });
});

describe('rechazos anotados', () => {
  it('quedan en la base hasta que la persona los confirma', async () => {
    const db = new TestDatabase([BRANDS]);
    const change = { table: 'ope_marca', id: BRAND_ID, code: 'datos_invalidos', message: 'No.' };
    await recordRejection(db.powerSync, change);
    await recordRejection(db.powerSync, { ...change, id: 'marca-2' });

    const pending = await unconfirmedRejections(db.powerSync);
    expect(pending.map(({ note: _note, ...rest }) => rest)).toEqual([
      change,
      { ...change, id: 'marca-2' },
    ]);

    await confirmRejections(db.powerSync, [pending[0].note]);
    expect((await unconfirmedRejections(db.powerSync)).map(({ id }) => id)).toEqual(['marca-2']);
  });
});

/** Un dispositivo con su base en claro conectada y en línea, y lo que el paso necesita de la app. */
function setUp() {
  const device = new TestDevice([BRANDS]);
  const plain = device.plain as TestDatabase;
  plain.emitStatus({ connected: true, hasSynced: true });
  const cancel = new AbortController();
  const session = { owned: true };
  const connected: TestDatabase[] = [];
  const context: MoveContext = {
    plain: plain.powerSync,
    target: device.target,
    owner: TEST_DB_FILE,
    tables: [BRANDS],
    ownsSession: () => session.owned,
    signal: cancel.signal,
    connect: async (encrypted) => {
      const database = encrypted as unknown as TestDatabase;
      connected.push(database);
      await database.connect({
        powerSyncEndpoint: 'http://powersync.test',
        authenticator: { resolveCredentials: async () => 'token' },
        upload: async () => undefined,
        checkpointMode: 'requests',
      });
    },
  };
  return { device, plain, cancel, session, connected, context };
}

/** La base cifrada, que el paso crea a medio camino. */
function encryptedOf(device: TestDevice): TestDatabase {
  return device.encrypted as TestDatabase;
}

/** Lo que el dispositivo conserva cuando el paso se canceló: nada de la base cifrada. */
function expectDiscarded(device: TestDevice) {
  expect(device.mark).toBeNull();
  expect(device.encrypted).toBeNull();
  expect(device.hasKey).toBe(false);
}

describe('moveToEncrypted', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sigue la secuencia y deja la base cifrada como la vigente, verificada', async () => {
    const { device, plain, connected, context } = setUp();
    await expect(moveToEncrypted(context)).resolves.toBe('switched');

    expect(device.steps).toEqual([
      'marca preparando',
      'crea',
      'reabre',
      'marca cifrada',
      'activada',
    ]);
    expect(device.mark).toBe('cifrada');
    expect(plain.disconnects).toBe(1);
    expect(plain.closed).toBe(true);
    const encrypted = encryptedOf(device);
    expect(encrypted.closed).toBe(true);
    // Baja por su cuenta, en el modo que deja pedir el punto de control.
    expect(connected).toEqual([encrypted]);
    expect(encrypted.connections.map(({ checkpointMode }) => checkpointMode)).toEqual(['requests']);
    expect(encrypted.checkpointRequests).toBe(1);
    await expect(isVerified(encrypted.powerSync)).resolves.toBe(true);
    await expect(encrypted.getAll(`SELECT dueno FROM "${TRANSITION_TABLE}"`)).resolves.toEqual([
      { dueno: TEST_DB_FILE },
    ]);
  });

  it('la marca «preparando» se escribe antes de crear la base cifrada y «cifrada» al final', async () => {
    const { device, plain, context } = setUp();
    const seen: string[] = [];
    const { create, activate } = device.target;
    device.target.create = async () => {
      seen.push(
        `crear: marca ${device.mark}, en claro ${plain.linked ? 'conectada' : 'desconectada'}`,
      );
      return create();
    };
    device.target.activate = async () => {
      seen.push(`activar: verificada ${await isVerified(encryptedOf(device).powerSync)}`);
      return activate();
    };
    await moveToEncrypted(context);
    expect(seen).toEqual(['crear: marca null, en claro desconectada', 'activar: verificada true']);
  });

  describe('paso 1: la cola de la base en claro', () => {
    it('sin conexión no empieza: la base en claro sigue como estaba', async () => {
      const { device, plain, context } = setUp();
      plain.emitStatus({ connected: false });
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS);
      await expect(moving).resolves.toBe('kept');
      expect(plain.disconnects).toBe(0);
      expect(plain.closed).toBe(false);
      expect(device.steps).toEqual([]);
    });

    it('si se cancela mientras espera, tampoco empieza', async () => {
      const { device, plain, cancel, context } = setUp();
      plain.emitStatus({ connected: false });
      const moving = moveToEncrypted(context);
      cancel.abort();
      await expect(moving).resolves.toBe('kept');
      expect(plain.disconnects).toBe(0);
      expect(device.steps).toEqual([]);
    });

    it('espera a que la cola baje y solo se rinde si deja de bajar', async () => {
      const { device, plain, context } = setUp();
      const first = plain.enqueue(SAVE);
      const second = plain.enqueue(SAVE);
      const moving = moveToEncrypted(context);
      // Cada guardado que sube cuenta como avance: el plazo vuelve a empezar.
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS - 1000);
      await first();
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS - 1000);
      expect(plain.disconnects).toBe(0);
      await second();
      await jest.advanceTimersByTimeAsync(1000);
      await expect(moving).resolves.toBe('switched');
      expect(device.mark).toBe('cifrada');
    });

    it('con la cola detenida más allá del plazo no desconecta ni crea la base cifrada', async () => {
      const { device, plain, context } = setUp();
      plain.enqueue(SAVE);
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS);
      await expect(moving).resolves.toBe('kept');
      expect(plain.disconnects).toBe(0);
      expect(device.steps).toEqual([]);
    });

    it('con un envío en curso espera, aunque la cola ya esté vacía', async () => {
      const { plain, context } = setUp();
      plain.emitStatus({ uploading: true });
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(1000);
      expect(plain.disconnects).toBe(0);
      plain.emitStatus({ uploading: false });
      await jest.advanceTimersByTimeAsync(1000);
      await expect(moving).resolves.toBe('switched');
    });

    it('con un rechazo sin confirmar no empieza: la cola vacía no prueba que todo se aceptó', async () => {
      const { device, plain, context } = setUp();
      await recordRejection(plain.powerSync, {
        table: 'ope_marca',
        id: BRAND_ID,
        code: 'conflicto_version',
        message: '',
      });
      await expect(moveToEncrypted(context)).resolves.toBe('kept');
      expect(plain.disconnects).toBe(0);
      expect(device.steps).toEqual([]);
    });
  });

  it('si la base en claro deja de responder mientras espera su cola, el paso no empieza', async () => {
    const { device, plain, context } = setUp();
    plain.enqueue(SAVE);
    const moving = moveToEncrypted(context);
    await jest.advanceTimersByTimeAsync(1000);
    // La sesión terminó y la base se cerró: ya no se le puede preguntar nada.
    plain.get = async () => {
      throw new Error('La base está cerrada.');
    };
    await jest.advanceTimersByTimeAsync(1000);
    await expect(moving).resolves.toBe('kept');
    expect(device.steps).toEqual([]);
  });

  it('si deja de responder ya desconectada, no crea la base cifrada', async () => {
    const { device, plain, context } = setUp();
    const release = plain.holdDisconnect();
    const moving = moveToEncrypted(context);
    await jest.advanceTimersByTimeAsync(1000);
    plain.get = async () => {
      throw new Error('La base está cerrada.');
    };
    release();
    await expect(moving).resolves.toBe('reconnect');
    expect(device.steps).toEqual([]);
  });

  describe('paso 2: detener la base en claro', () => {
    it('con la desconexión en curso más allá del plazo no cierra, no crea y sigue esperando', async () => {
      const { device, plain, context } = setUp();
      const release = plain.holdDisconnect();
      let outcome: string | null = null;
      const moving = moveToEncrypted(context).then((result) => {
        outcome = result;
      });
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS * 3);
      expect(outcome).toBeNull();
      expect(plain.closed).toBe(false);
      expect(device.steps).toEqual([]);
      expect(device.mark).toBeNull();

      // Cuando regresa, el paso ya no sigue en esta apertura: toca reconectar.
      release();
      await moving;
      expect(outcome).toBe('reconnect');
      expect(plain.closed).toBe(false);
      expect(device.steps).toEqual([]);
    });

    it('si la cola ya no está vacía al volver a contarla, no crea la base cifrada', async () => {
      const { device, plain, context } = setUp();
      const release = plain.holdDisconnect();
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(1000);
      plain.enqueue(SAVE);
      release();
      await expect(moving).resolves.toBe('reconnect');
      expect(plain.closed).toBe(false);
      expect(device.steps).toEqual([]);
    });
  });

  describe('paso 4: la descarga propia y el punto de control', () => {
    it('no activa la base cifrada mientras el punto de control no se confirma', async () => {
      const { device, context } = setUp();
      device.holdsCheckpoints = true;
      const moving = moveToEncrypted(context);
      // Conectada y con la descarga inicial hecha, pero sin el punto: sigue esperando.
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS / 2);
      expect(encryptedOf(device).currentStatus.hasSynced).toBe(true);
      expect(device.mark).toBe('preparando');
      expect(device.steps).toEqual(['marca preparando', 'crea']);

      encryptedOf(device).confirmCheckpoints();
      await expect(moving).resolves.toBe('switched');
      expect(device.mark).toBe('cifrada');
    });

    it('si el punto de control no llega en el plazo, descarta la base cifrada', async () => {
      const { device, plain, context } = setUp();
      device.holdsCheckpoints = true;
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS);
      await expect(moving).resolves.toBe('reconnect');
      expectDiscarded(device);
      expect(device.steps).toEqual(['marca preparando', 'crea', 'descarta']);
      expect(plain.closed).toBe(false);
    });

    it('si el servicio no atiende el modo de peticiones, descarta la base cifrada', async () => {
      const { device, context } = setUp();
      context.connect = async (encrypted) => {
        // Conectada en el modo anterior: no se le puede pedir un punto de control.
        await (encrypted as unknown as TestDatabase).connect({
          powerSyncEndpoint: 'http://powersync.test',
          authenticator: { resolveCredentials: async () => 'token' },
          upload: async () => undefined,
        });
      };
      await expect(moveToEncrypted(context)).resolves.toBe('reconnect');
      expectDiscarded(device);
    });

    it('mientras la descarga avanza espera; si deja de avanzar, descarta la base cifrada', async () => {
      const { device, plain, context } = setUp();
      device.holdsDownload = true;
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS - 1000);
      encryptedOf(device).emitStatus({ connected: true, downloaded: 500 });
      await jest.advanceTimersByTimeAsync(INACTIVITY_LIMIT_MS - 1000);
      expect(device.mark).toBe('preparando');
      expect(device.encrypted).not.toBeNull();

      await jest.advanceTimersByTimeAsync(2000);
      await expect(moving).resolves.toBe('reconnect');
      expectDiscarded(device);
      expect(plain.closed).toBe(false);
    });

    it('lo que la base en claro anotó como aceptado tiene que haber llegado con una versión mayor', async () => {
      const { device, plain, context } = setUp();
      await plain.execute(
        `INSERT INTO "${ACCEPTED_TABLE}" (id, version_capturada, version_enviada) VALUES (?, ?, ?)`,
        [`ope_marca:${BRAND_ID}`, 3, 3],
      );
      const { create } = device.target;
      device.target.create = async () => {
        const created = await create();
        // La edición aceptada dejó la versión 4, y a la base cifrada le llegó la 3.
        encryptedOf(device).seed('ope_marca', { id: BRAND_ID, id_estatus_fk: 1, version: 3 });
        return created;
      };
      await expect(moveToEncrypted(context)).resolves.toBe('reconnect');
      expectDiscarded(device);
    });

    it.each([
      ['con la versión que dejó', { id: BRAND_ID, id_estatus_fk: 1, version: 4 }],
      ['ya inactivo', { id: BRAND_ID, id_estatus_fk: 2, version: 3 }],
      ['fuera de lo que baja, por inactivo', null],
    ])('acepta el registro que llegó %s', async (_case, row) => {
      const { device, plain, context } = setUp();
      await plain.execute(
        `INSERT INTO "${ACCEPTED_TABLE}" (id, version_capturada, version_enviada) VALUES (?, ?, ?)`,
        [`ope_marca:${BRAND_ID}`, 3, 3],
      );
      const { create } = device.target;
      device.target.create = async () => {
        const created = await create();
        if (row) {
          encryptedOf(device).seed('ope_marca', row);
        }
        return created;
      };
      await expect(moveToEncrypted(context)).resolves.toBe('switched');
    });
  });

  describe('paso 5: verificar la base cifrada', () => {
    it('si no vuelve a abrir con su llave, se descarta', async () => {
      const { device, context } = setUp();
      device.target.reopen = async () => {
        throw new Error('La base cifrada no tiene una llave con la que abrir.');
      };
      await expect(moveToEncrypted(context)).resolves.toBe('reconnect');
      expectDiscarded(device);
    });

    it('si al reabrir no es de la misma persona, negocio y entorno, se descarta', async () => {
      const { device, context } = setUp();
      const { reopen } = device.target;
      device.target.reopen = async () => {
        const reopened = await reopen();
        await reopened.execute(`UPDATE "${TRANSITION_TABLE}" SET dueno = ?`, [
          'prueba_business-2_user-1.db',
        ]);
        return reopened;
      };
      await expect(moveToEncrypted(context)).resolves.toBe('reconnect');
      expectDiscarded(device);
    });

    it('si al reabrir trae cola, se descarta', async () => {
      const { device, context } = setUp();
      const { reopen } = device.target;
      device.target.reopen = async () => {
        const reopened = await reopen();
        encryptedOf(device).enqueue(SAVE);
        return reopened;
      };
      await expect(moveToEncrypted(context)).resolves.toBe('reconnect');
      expectDiscarded(device);
    });
  });

  describe('paso 6: el cambio de base', () => {
    it('si la marca «cifrada» no queda escrita, la base cifrada se descarta y sigue la de siempre', async () => {
      const { device, plain, context } = setUp();
      device.target.activate = async () => {
        throw new Error('La marca del paso a la base cifrada no quedó guardada.');
      };
      await expect(moveToEncrypted(context)).resolves.toBe('reconnect');
      expectDiscarded(device);
      expect(plain.closed).toBe(false);
    });
  });

  describe('pérdida de la sesión', () => {
    it('después de desconectar, la base cifrada ni siquiera se crea', async () => {
      const { device, plain, session, context } = setUp();
      const release = plain.holdDisconnect();
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(1000);
      session.owned = false;
      release();
      await expect(moving).resolves.toBe('reconnect');
      expect(device.steps).toEqual(['descarta']);
      expectDiscarded(device);
    });

    it('durante la descarga, la base cifrada se descarta con su llave y la marca', async () => {
      const { device, session, context } = setUp();
      device.holdsDownload = true;
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(1000);
      expect(device.mark).toBe('preparando');
      session.owned = false;
      await jest.advanceTimersByTimeAsync(1000);
      await expect(moving).resolves.toBe('reconnect');
      expectDiscarded(device);
    });

    it('la espera del punto de control se cancela en cuanto la app deja esta base', async () => {
      const { device, cancel, context } = setUp();
      device.holdsCheckpoints = true;
      const moving = moveToEncrypted(context);
      await jest.advanceTimersByTimeAsync(1000);
      cancel.abort();
      await expect(moving).resolves.toBe('reconnect');
      expectDiscarded(device);
    });

    it('entre la verificación y la marca, la marca «cifrada» no se escribe', async () => {
      const { device, session, context } = setUp();
      const { reopen } = device.target;
      device.target.reopen = async () => {
        const reopened = await reopen();
        session.owned = false;
        return reopened;
      };
      await expect(moveToEncrypted(context)).resolves.toBe('reconnect');
      expect(device.steps).not.toContain('marca cifrada');
      expectDiscarded(device);
    });
  });
});
