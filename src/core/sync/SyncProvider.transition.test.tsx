import type { CrudEntry } from '@powersync/common';
import { UpdateType } from '@powersync/common';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { SessionStore } from '@/core/auth';
import { t } from '@/core/i18n';
import type { FakeHandler } from '@/core/testing';
import { createGrant, createSignedInStore, renderWithApp } from '@/core/testing';
import { Text } from '@/ui';

import type { OpenDatabase } from './database.types';
import { SyncProvider, useLocalSource } from './SyncProvider';
import { TEST_DB_FILE, TestDatabase, TestDevice } from './testDatabase';
import { INACTIVITY_LIMIT_MS, unconfirmedRejections } from './transition';
import type { LocalTable } from './types';

/**
 * El paso de la base en claro a la cifrada, con la app completa (ADR 0005):
 * qué ve la persona, qué sale hacia la API y qué queda en el dispositivo.
 */

const BRANDS: LocalTable = {
  table: 'ope_marca',
  fields: { name: { column: 'nombre', type: 'text' } },
};
const BRAND_ID = 'marca-1';
const TOKEN = {
  token: 'token-de-sync',
  expires_at: '2026-12-18T12:15:00Z',
  endpoint: 'http://powersync.test',
};
const KEY = 'cliente-1:1';
const SHOWN_PLAIN = `base: ${TEST_DB_FILE}`;
const SHOWN_ENCRYPTED = 'base: cifrada';

/** Una inactivación de la marca, como la guarda PowerSync en su cola. */
function deactivation(): CrudEntry[] {
  return [
    {
      table: 'ope_marca',
      id: BRAND_ID,
      op: UpdateType.PATCH,
      opData: { id_estatus_fk: 2 },
      clientId: 1,
      metadata: '{"version":3}',
    } as unknown as CrudEntry,
  ];
}

/** Lo que las pantallas reciben: con qué base trabaja la app. */
function Shown() {
  const source = useLocalSource('/brands/');
  return <Text>{`base: ${(source?.database as unknown as TestDatabase).label}`}</Text>;
}

interface Operation {
  key: string;
  id: string;
}

/**
 * La API, que sobrevive a los cierres de la app. Como la de verdad, aplica cada
 * operación una vez por su llave: una repetida recibe la misma respuesta.
 */
function createServer(status: 'accepted' | 'rejected' = 'accepted') {
  const applied = new Map<string, number>();
  const sent = new Map<string, string>();
  const changed: string[] = [];
  let held: Promise<void> | null = null;
  const upload: FakeHandler = async (request) => {
    const { operations } = request.body as { operations: Operation[] };
    for (const operation of operations) {
      const content = JSON.stringify(operation);
      if (sent.has(operation.key) && sent.get(operation.key) !== content) {
        changed.push(operation.key);
      }
      sent.set(operation.key, content);
      if (!applied.has(operation.key)) {
        applied.set(operation.key, 1);
      }
    }
    await held;
    return {
      body: {
        results: operations.map(({ key, id }) =>
          status === 'accepted'
            ? { key, id, status }
            : { key, id, status, error: { code: 'conflicto_version', message: 'Otra versión.' } },
        ),
      },
    };
  };
  return {
    upload,
    /** Cuántas veces se aplicó cada operación. */
    applied,
    /** Llaves que llegaron repetidas con otro contenido. */
    changed,
    /** La respuesta de cada subida queda en camino hasta llamar a la función que devuelve. */
    hold(): () => void {
      let release = () => undefined as void;
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        held = null;
        release();
      };
    },
  };
}

type Server = ReturnType<typeof createServer>;

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

const OFFLINE = t('sync.offlineMessage');

/** Abre la app en el dispositivo, con una sesión nueva contra la misma API. */
async function openApp(
  device: TestDevice,
  server: Server = createServer(),
  routes: Record<string, FakeHandler> = {},
  open: OpenDatabase = device.open,
) {
  const { store, api } = await createSignedInStore([], {
    'POST /sync/token/': () => ({ body: TOKEN }),
    'POST /sync/upload/': server.upload,
    'POST /auth/logout/': () => ({ status: 204 }),
    ...routes,
  });
  const view = await renderWithApp(
    <SyncProvider
      dbName="prueba"
      onLocalChange={jest.fn()}
      open={open}
      resources={[['/brands/', BRANDS]]}
    >
      <Shown />
    </SyncProvider>,
    store,
  );
  return { store, api, view };
}

/** Un dispositivo con su base en claro y un guardado sin subir. */
function deviceWithQueue() {
  const device = new TestDevice([BRANDS]);
  const plain = device.plain as TestDatabase;
  plain.seed('ope_marca', { id: BRAND_ID, nombre: 'Norma', id_estatus_fk: 1, version: 3 });
  const complete = plain.enqueue(deactivation());
  return { device, plain, complete };
}

/** Lo que el dispositivo conserva cuando el paso se canceló: nada de la base cifrada. */
function expectDiscarded(device: TestDevice) {
  expect(device.mark).toBeNull();
  expect(device.encrypted).toBeNull();
  expect(device.hasKey).toBe(false);
}

/** Otro negocio de la misma persona, para cambiar de sesión a medio paso. */
function secondBusiness() {
  const grant = createGrant([], 2);
  grant.summary.business = { ...grant.summary.business, id: 'business-2' };
  const other = new TestDatabase([BRANDS], 'prueba_business-2_user-1.db');
  return { other, switchRoute: { 'POST /auth/switch/': () => ({ body: grant }) } };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('paso de la base en claro a la cifrada', () => {
  it('mientras dura no entrega ninguna base; al terminar entrega la cifrada, con la cola ya subida', async () => {
    const { device, plain, complete } = deviceWithQueue();
    const server = createServer();
    const { api } = await openApp(device, server);

    // Nadie escribe mientras dura: las pantallas todavía no existen.
    expect(screen.getByTestId('sync-encrypting')).toBeTruthy();
    expect(screen.queryByText(SHOWN_PLAIN)).toBeNull();

    await advance(1000);
    expect(await screen.findByText(SHOWN_ENCRYPTED)).toBeTruthy();
    expect(screen.queryByTestId('sync-encrypting')).toBeNull();
    // Desconectar la base en claro fue parte del paso: no es una conexión perdida.
    expect(screen.queryByText(OFFLINE)).toBeNull();

    // La cola subió por la base en claro, una sola vez, antes de retirarla.
    expect(complete).toHaveBeenCalledTimes(1);
    expect(api.requestsTo('POST /sync/upload/')).toHaveLength(1);
    expect([...server.applied]).toEqual([[KEY, 1]]);
    expect(plain.closed).toBe(true);
    expect(device.plain).toBeNull();
    expect(device.mark).toBe('cifrada');
    // La base cifrada bajó en el modo de peticiones y después se conectó como cualquier otra.
    const encrypted = device.encrypted as TestDatabase;
    await waitFor(() =>
      expect(encrypted.connections.map(({ checkpointMode }) => checkpointMode)).toEqual([
        'requests',
        undefined,
      ]),
    );
  });

  it('una base que no puede pasar a cifrada se entrega de inmediato, como siempre', async () => {
    const plain = new TestDatabase([BRANDS], TEST_DB_FILE);
    await openApp(new TestDevice([BRANDS]), createServer(), {}, () => plain.opened());
    expect(await screen.findByText(SHOWN_PLAIN)).toBeTruthy();
    expect(screen.queryByTestId('sync-encrypting')).toBeNull();
  });

  describe('si la app se cierra a medias, cada operación se aplica una sola vez', () => {
    const CUTS: readonly (readonly [string, (device: TestDevice, server: Server) => void])[] = [
      ['con la respuesta de la subida en camino', (_device, server) => void server.hold()],
      ['con la desconexión en curso', (device) => void device.plain?.holdDisconnect()],
      [
        'recién escrita la marca «preparando»',
        (device) => {
          device.stopsAt = 'crea';
        },
      ],
      [
        'durante la descarga de la base cifrada',
        (device) => {
          device.holdsDownload = true;
          device.stopsAt = 'descarta';
        },
      ],
      [
        'esperando el punto de control',
        (device) => {
          device.holdsCheckpoints = true;
          device.stopsAt = 'descarta';
        },
      ],
      [
        'verificada, antes de la marca «cifrada»',
        (device) => {
          device.stopsAt = 'marca cifrada';
        },
      ],
      [
        'recién escrita la marca «cifrada»',
        (device) => {
          device.stopsAt = 'activada';
        },
      ],
    ];

    it.each(CUTS)('%s', async (_cut, cutHere) => {
      const { device } = deviceWithQueue();
      const server = createServer();
      cutHere(device, server);
      const first = await openApp(device, server);
      await advance(2000);
      expect(screen.queryByText(SHOWN_ENCRYPTED)).toBeNull();
      expect(screen.queryByText(SHOWN_PLAIN)).toBeNull();

      // La app se cierra ahí. Al abrir de nuevo, la marca decide y el paso termina.
      await act(async () => first.view.unmount());
      server.hold()();
      device.restart();
      const second = await openApp(device, server);
      await advance(2000);
      expect(await screen.findByText(SHOWN_ENCRYPTED)).toBeTruthy();

      expect([...server.applied]).toEqual([[KEY, 1]]);
      expect(server.changed).toEqual([]);
      expect(device.mark).toBe('cifrada');
      expect(device.plain).toBeNull();
      // La base cifrada nunca subió nada: la cola no se copia.
      const uploads = [first, second].flatMap(({ api }) => api.requestsTo('POST /sync/upload/'));
      expect(uploads.length).toBeLessThanOrEqual(2);
    });
  });

  describe('marca ausente con la base cifrada presente', () => {
    it.each([
      ['ambiguous', 'sync.ambiguous'],
      ['unmarked', 'sync.unmarked'],
    ] as const)(
      'en el estado «%s» muestra qué pasa y no entrega, conecta ni sube nada',
      async (reason, message) => {
        const { device, plain, complete } = deviceWithQueue();
        const { api } = await openApp(device, createServer(), {}, async () => ({
          status: 'locked',
          reason,
        }));
        await advance(INACTIVITY_LIMIT_MS);
        expect(screen.getByText(t(message))).toBeTruthy();
        expect(screen.queryByText(SHOWN_PLAIN)).toBeNull();
        expect(screen.queryByText(SHOWN_ENCRYPTED)).toBeNull();
        expect(api.requestsTo('POST /sync/token/')).toEqual([]);
        expect(api.requestsTo('POST /sync/upload/')).toEqual([]);
        expect(plain.connections).toEqual([]);
        expect(complete).not.toHaveBeenCalled();
      },
    );
  });

  describe('pérdida de la sesión', () => {
    it('durante la subida: la base cifrada no llega a crearse y la base en claro sigue su regla de cierre', async () => {
      const { device, plain } = deviceWithQueue();
      const server = createServer();
      server.hold();
      const { store } = await openApp(device, server);
      await advance(1000);
      await act(() => store.signOut());
      await advance(INACTIVITY_LIMIT_MS);

      expect(device.steps).toEqual([]);
      expectDiscarded(device);
      // Su cola no alcanzó a subir: la base en claro se cierra y se conserva con ella.
      await waitFor(() => expect(plain.closed).toBe(true));
      expect(plain.cleared).toBe(false);
    });

    it('durante la descarga de la base cifrada: se descarta con su llave y no pide nada con la sesión nueva', async () => {
      const { device, plain } = deviceWithQueue();
      device.holdsDownload = true;
      const { other, switchRoute } = secondBusiness();
      const open: OpenDatabase = (schema, filename) =>
        filename === TEST_DB_FILE ? device.open(schema, filename) : other.opened();
      const { store, api } = await openApp(device, createServer(), switchRoute, open);
      await advance(1000);
      const encrypted = device.encrypted as TestDatabase;
      expect(device.mark).toBe('preparando');
      expect(encrypted.connections).toHaveLength(1);

      await act(() => store.switchBusiness('business-2'));
      await advance(1000);

      expect(device.steps).not.toContain('marca cifrada');
      expectDiscarded(device);
      expect(encrypted.closed).toBe(true);
      // Al cambiar de negocio, la base en claro se conserva con lo suyo.
      expect(plain.cleared).toBe(false);
      // Lo que PowerSync todavía intente con la base descartada no sale con el token nuevo.
      const tokens = api.requestsTo('POST /sync/token/').length;
      const [connection] = encrypted.connections;
      await expect(connection.authenticator.resolveCredentials()).rejects.toThrow();
      await connection.upload({ database: encrypted.powerSync });
      expect(api.requestsTo('POST /sync/token/')).toHaveLength(tokens);
      expect(api.requestsTo('POST /sync/upload/')).toHaveLength(1);
      expect(encrypted.connections).toHaveLength(1);
    });

    it('entre la verificación y la marca: la marca «cifrada» no se escribe', async () => {
      const { device } = deviceWithQueue();
      const { reopen } = device.target;
      let session: SessionStore | undefined;
      device.target.reopen = async () => {
        const reopened = await reopen();
        await session?.signOut();
        return reopened;
      };
      const { store } = await openApp(device);
      session = store;
      await advance(2000);

      expect(device.steps).toContain('reabre');
      expect(device.steps).not.toContain('marca cifrada');
      expectDiscarded(device);
      expect(screen.queryByText(SHOWN_ENCRYPTED)).toBeNull();
    });
  });

  describe('la sesión se pierde con la base cifrada a medias y su cierre tarda', () => {
    const SHOWN_OTHER = 'base: prueba_business-2_user-1.db';

    /**
     * El paso en `preparando`, con el cierre de su base cifrada detenido hasta
     * soltarlo: cancelarlo no lo termina. `events` anota, en orden, cada apertura
     * del archivo de la sesión y cuándo terminan el cierre y el descarte.
     */
    async function preparingWithSlowClose(
      routes: Record<string, FakeHandler> = {},
      elsewhere?: TestDatabase,
    ) {
      const { device } = deviceWithQueue();
      device.holdsDownload = true;
      const events: string[] = [];
      const open: OpenDatabase = (schema, filename) => {
        if (filename !== TEST_DB_FILE && elsewhere) {
          return elsewhere.opened();
        }
        events.push('abre');
        return device.open(schema, filename);
      };
      const { discard } = device.target;
      device.target.discard = async () => {
        await discard();
        events.push('descarta');
      };
      const sameAccount = { 'POST /auth/exchange/': () => ({ body: createGrant([], 2) }) };
      const app = await openApp(device, createServer(), { ...sameAccount, ...routes }, open);
      await advance(1000);
      const encrypted = device.encrypted as TestDatabase;
      expect(device.mark).toBe('preparando');
      expect(encrypted.connections).toHaveLength(1);

      let finishClose = () => undefined as void;
      const closing = new Promise<void>((resolve) => {
        finishClose = resolve;
      });
      const close = encrypted.close.bind(encrypted);
      jest.spyOn(encrypted, 'close').mockImplementation(async () => {
        await closing;
        await close();
        events.push('cierra la cifrada');
      });
      return { ...app, device, encrypted, events, finishClose };
    }

    it('la misma cuenta no abre su base hasta que el paso anterior cerró y descartó la suya, y el paso nuevo conserva su base, su llave y su marca', async () => {
      const { store, device, encrypted, events, finishClose } = await preparingWithSlowClose();
      await act(() => store.signOut());
      await advance(1000);
      // El paso anterior ya se canceló, pero no ha terminado: su base sigue sin cerrar.
      expect(encrypted.close).toHaveBeenCalledTimes(1);
      expect(encrypted.closed).toBe(false);

      device.holdsDownload = false;
      await act(() => store.signInWithGoogle());
      await advance(2000);
      expect(store.getState().status).toBe('signedIn');
      // Con esa limpieza pendiente nadie vuelve a abrir el archivo ni toca lo del paso anterior.
      expect(events).toEqual(['abre']);
      expect(device.encrypted).toBe(encrypted);
      expect(device.mark).toBe('preparando');
      expect(device.hasKey).toBe(true);

      await act(async () => finishClose());
      await advance(2000);
      expect(await screen.findByText(SHOWN_ENCRYPTED)).toBeTruthy();
      // El cierre y el descarte anteriores terminaron antes de la apertura nueva; la
      // última apertura es la de la base ya cifrada.
      expect(events).toEqual(['abre', 'cierra la cifrada', 'descarta', 'abre', 'abre']);
      // El paso nuevo terminó con lo suyo intacto.
      expect(device.encrypted).not.toBeNull();
      expect(device.encrypted).not.toBe(encrypted);
      expect(device.hasKey).toBe(true);
      expect(device.mark).toBe('cifrada');
    });

    it('si el paso anterior no pudo descartar su base cifrada, el archivo queda bloqueado y todo se conserva', async () => {
      const { store, device, encrypted, events, finishClose } = await preparingWithSlowClose();
      device.target.discard = async () => {
        throw new Error('disco');
      };
      await act(() => store.signOut());
      await act(async () => finishClose());
      await advance(1000);

      await act(() => store.signInWithGoogle());
      await advance(2000);
      expect(screen.getByText(t('sync.openFailed'))).toBeTruthy();
      expect(events).toEqual(['abre', 'cierra la cifrada']);
      expect(device.encrypted).toBe(encrypted);
      expect(device.mark).toBe('preparando');
      expect(device.hasKey).toBe(true);
    });

    it('si el paso anterior no pudo cerrar su base cifrada, no la descarta: el archivo queda bloqueado y todo se conserva', async () => {
      const { store, device, encrypted, events } = await preparingWithSlowClose();
      jest.spyOn(encrypted, 'close').mockRejectedValue(new Error('disco'));
      const discard = jest.spyOn(device.target, 'discard');
      await act(() => store.signOut());
      await advance(1000);
      expect(encrypted.close).toHaveBeenCalledTimes(1);

      await act(() => store.signInWithGoogle());
      await advance(2000);
      expect(screen.getByText(t('sync.openFailed'))).toBeTruthy();
      expect(discard).not.toHaveBeenCalled();
      expect(events).toEqual(['abre']);
      expect(device.encrypted).toBe(encrypted);
      expect(device.mark).toBe('preparando');
      expect(device.hasKey).toBe(true);
    });

    it('otro negocio no espera a esa limpieza: abre su base de inmediato', async () => {
      const { other, switchRoute } = secondBusiness();
      const { store, encrypted, events } = await preparingWithSlowClose(switchRoute, other);
      await act(() => store.switchBusiness('business-2'));
      await advance(1000);

      expect(screen.getByText(SHOWN_OTHER)).toBeTruthy();
      expect(encrypted.close).toHaveBeenCalledTimes(1);
      expect(encrypted.closed).toBe(false);
      expect(events).toEqual(['abre']);
    });
  });

  describe('plazos', () => {
    it('vencido antes de desconectar: entrega la base en claro conectada y la operación se aplica una vez', async () => {
      const { device, plain, complete } = deviceWithQueue();
      const server = createServer();
      const release = server.hold();
      const { api } = await openApp(device, server);
      await advance(INACTIVITY_LIMIT_MS + 1000);

      expect(screen.getByText(SHOWN_PLAIN)).toBeTruthy();
      expect(plain.connections).toHaveLength(1);
      expect(plain.disconnects).toBe(0);
      expect(plain.linked).toBe(true);
      expect(device.steps).toEqual([]);
      expect(device.mark).toBeNull();
      expect(complete).not.toHaveBeenCalled();

      // La respuesta llega tarde y solo toca la base en claro.
      await act(async () => release());
      await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
      expect(api.requestsTo('POST /sync/upload/')).toHaveLength(1);
      expect([...server.applied]).toEqual([[KEY, 1]]);
      expect(device.steps).toEqual([]);
    });

    it('vencido con la desconexión en curso: no cierra, no crea ni entrega hasta que regresa; después reconecta', async () => {
      const { device, plain } = deviceWithQueue();
      const release = plain.holdDisconnect();
      await openApp(device);
      await advance(INACTIVITY_LIMIT_MS * 3);

      expect(plain.disconnects).toBe(1);
      expect(plain.closed).toBe(false);
      expect(device.steps).toEqual([]);
      expect(device.mark).toBeNull();
      // Sin base entregada no hay dónde escribir.
      expect(screen.queryByText(SHOWN_PLAIN)).toBeNull();
      expect(screen.getByTestId('sync-encrypting')).toBeTruthy();

      await act(async () => release());
      expect(screen.queryByText(OFFLINE)).toBeNull();
      await advance(1000);
      expect(screen.getByText(SHOWN_PLAIN)).toBeTruthy();
      expect(screen.queryByText(OFFLINE)).toBeNull();
      // Una desconexión entre dos conexiones: queda una sola abierta.
      expect(plain.connections).toHaveLength(2);
      expect(plain.disconnects).toBe(1);
      expect(plain.linked).toBe(true);
      expect(plain.closed).toBe(false);
      expect(device.steps).toEqual([]);
    });
  });

  it('una conexión que se pierde de verdad durante el paso se avisa al entregar la base en claro', async () => {
    const { device, plain } = deviceWithQueue();
    const server = createServer();
    server.hold();
    await openApp(device, server);
    await act(async () => plain.emitStatus({ connected: false }));
    expect(screen.queryByText(OFFLINE)).toBeNull();

    await advance(INACTIVITY_LIMIT_MS + 1000);
    expect(screen.getByText(SHOWN_PLAIN)).toBeTruthy();
    expect(screen.getByText(OFFLINE)).toBeTruthy();
    expect(plain.disconnects).toBe(0);
  });

  it('sin conexión al abrir, entrega la base en claro sin esperar el plazo', async () => {
    const { device, plain } = deviceWithQueue();
    plain.connectError = new Error('Sin red');
    await openApp(device);
    await advance(1000);
    expect(screen.getByText(SHOWN_PLAIN)).toBeTruthy();
    expect(device.steps).toEqual([]);
    expect(plain.disconnects).toBe(0);
  });

  it('un rechazo queda anotado y el paso espera a que la persona lo confirme', async () => {
    // El diálogo del aviso se anima con temporizadores propios: aquí corren los de verdad.
    jest.useRealTimers();
    const patient = { timeout: 5000 };
    const { device, plain, complete } = deviceWithQueue();
    const server = createServer('rejected');
    const first = await openApp(device, server);

    // La base en claro se entrega con su aviso, y la cifrada no se crea.
    expect(await screen.findByText(SHOWN_PLAIN, {}, patient)).toBeTruthy();
    expect(await screen.findByText(t('sync.rejectedTitle'))).toBeTruthy();
    expect(screen.getAllByText(t('sync.conflict'))).toHaveLength(1);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(device.steps).toEqual([]);
    await expect(unconfirmedRejections(plain.powerSync)).resolves.toHaveLength(1);

    // Sin confirmar, otra apertura tampoco empieza el paso.
    await act(async () => first.view.unmount());
    device.restart();
    const second = await openApp(device, server);
    expect(await screen.findByText(SHOWN_PLAIN, {}, patient)).toBeTruthy();
    expect(device.steps).toEqual([]);

    fireEvent.press(await screen.findByText(t('sync.rejectedConfirm')));
    await waitFor(() => expect(screen.queryByText(t('sync.rejectedTitle'))).toBeNull());
    await waitFor(() => expect(unconfirmedRejections(plain.powerSync)).resolves.toEqual([]));

    // Confirmado, el paso sigue en la siguiente apertura.
    await act(async () => second.view.unmount());
    device.restart();
    await openApp(device, server);
    expect(await screen.findByText(SHOWN_ENCRYPTED, {}, patient)).toBeTruthy();
    expect(device.mark).toBe('cifrada');
  });
});
