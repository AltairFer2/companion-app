import type {
  ApiClient,
  BusinessRegistration,
  ExchangeRequest,
  NamedReference,
  ProfileChanges,
  RequestOptions,
  Schemas,
  SessionGrant,
  SessionSummary,
  SwitchBusinessRequest,
  TokenSource,
} from '@/core/api';
import { ApiError, NetworkError, createApiClient, errorMessage } from '@/core/api';
import { t } from '@/core/i18n';

import type { IdentityProvider } from './identity.types';
import { SignInCancelledError } from './identity.types';
import type { SavedSession, TokenStorage } from './tokenStorage.types';
import { StorageError } from './tokenStorage.types';

/** Códigos con los que la API pide un paso más antes de abrir la sesión. */
const REGISTRATION_REQUIRED = 'registro_requerido';
const BUSINESS_SELECTION_REQUIRED = 'seleccion_de_negocio_requerida';

export type SessionState =
  /** Al abrir la app, mientras se intenta recuperar la sesión guardada. */
  | { status: 'restoring' }
  | {
      status: 'signedOut';
      notice?: string;
      /**
       * Cambios sin subir que la sesión que acaba de terminar dejó guardados en este
       * equipo. Suben cuando esa cuenta vuelve a entrar aquí.
       */
      keptChanges?: number;
    }
  /** La persona ya se identificó con Google pero no pertenece a ningún negocio. */
  | { status: 'registrationRequired' }
  /** La persona pertenece a varios negocios y debe elegir a cuál entrar. */
  | { status: 'businessSelectionRequired'; businesses: NamedReference[] }
  | { status: 'signedIn'; summary: SessionSummary };

/** Con qué se enrola este equipo como dispositivo del negocio de la sesión. */
export interface DeviceEnrollment {
  name: string;
  branchId: string;
  /** Con ella empiezan los folios de las ventas de este dispositivo. */
  series: string;
}

export interface SessionStoreOptions {
  baseUrl: string;
  identity: IdentityProvider;
  storage: TokenStorage;
  fetch?: typeof fetch;
}

function isNamedReference(value: unknown): value is NamedReference {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as NamedReference).id === 'string' &&
    typeof (value as NamedReference).name === 'string'
  );
}

function businessesOf(error: ApiError): NamedReference[] {
  const data = error.data as { businesses?: unknown } | undefined;
  return Array.isArray(data?.businesses) ? data.businesses.filter(isNamedReference) : [];
}

/**
 * La sesión de la persona: su identidad de Google se cambia por el token de
 * Mitsu, que trae su negocio, su rol y sus permisos. No depende de React, para
 * poder probarla sola; `SessionProvider` la conecta con las pantallas.
 *
 * El token de acceso vive solo en memoria. El de renovación lo guarda el
 * almacén seguro en Android y en el escritorio; en el navegador viaja en una cookie que este
 * código nunca ve.
 *
 * Fuera del navegador el resumen de la sesión se guarda junto al token, como una sola
 * unidad: si al abrir la app la API no contesta por falta de comunicación, se
 * entra con él, sin token de acceso, y la sesión se renueva con la API en
 * cuanto vuelve la red. Un fallo del almacén seguro nunca abre la sesión.
 *
 * La credencial del dispositivo enrolado sigue la misma regla: fuera del navegador va al
 * almacén seguro y con ella se liga cada sesión que llega sin dispositivo; en el
 * navegador va en otra cookie y la sesión la liga la API.
 */
export class SessionStore implements TokenSource {
  /** Cliente de la API que usa los tokens de esta sesión. */
  readonly api: ApiClient;

  private readonly identity: IdentityProvider;
  private readonly storage: TokenStorage;
  private readonly listeners = new Set<() => void>();
  private state: SessionState = { status: 'restoring' };
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  /** Token de Google en espera, mientras la persona registra o elige su negocio. */
  private pendingIdToken: string | null = null;
  /** Renovación en curso: varias peticiones con el token vencido comparten una sola. */
  private renewal: Promise<boolean> | null = null;
  /** Resumen guardado con el token, para abrir sin conexión. Nunca en el navegador. */
  private savedSummary: SessionSummary | null = null;
  /**
   * Turno de la sesión vigente: sube cada vez que se abre una sesión nueva o se
   * cierra. Una renovación, o una apertura, que contesta cuando el turno ya
   * cambió llega tarde y se descarta: nunca reabre una sesión cerrada ni pisa
   * a la más reciente, que es también la que quedó guardada.
   */
  private turn = 0;

  constructor({ baseUrl, identity, storage, fetch: doFetch }: SessionStoreOptions) {
    this.identity = identity;
    this.storage = storage;
    this.api = createApiClient({ baseUrl, tokens: this, fetch: doFetch });
  }

  getState = (): SessionState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getAccessToken(): string | null {
    return this.accessToken;
  }

  refresh(): Promise<boolean> {
    this.renewal ??= this.renew().finally(() => {
      this.renewal = null;
    });
    return this.renewal;
  }

  /**
   * Si la sesión se abrió sin conexión, con el resumen guardado, la renueva con
   * la API: la persona sigue con los permisos que la API tenga hoy, o sale si ya
   * no reconoce la sesión. Devuelve si la sesión puede hablar con la API.
   */
  renewIfOpenedOffline(): Promise<boolean> {
    return this.accessToken ? Promise.resolve(true) : this.refresh();
  }

  /** Al abrir la app: recupera la sesión con el token de renovación guardado. */
  async restore(): Promise<void> {
    if (await this.storage.isSignOutPending()) {
      // La última vez se salió sin red: primero se termina de cerrar esa sesión.
      await this.closeOnServer();
      this.setState({ status: 'signedOut' });
      return;
    }
    let saved: SavedSession | null;
    try {
      saved = await this.storage.read();
    } catch (error) {
      await this.failStorage(error);
      return;
    }
    this.refreshToken = saved?.refreshToken ?? null;
    this.savedSummary = saved?.summary ?? null;
    if (!this.usesCookie && !this.refreshToken) {
      this.setState({ status: 'signedOut' });
      return;
    }
    await this.refresh();
  }

  /** Abre Google y cambia la identidad por la sesión de Mitsu. */
  async signInWithGoogle(): Promise<void> {
    let idToken: string;
    try {
      idToken = await this.identity.signIn();
    } catch (error) {
      if (error instanceof SignInCancelledError) {
        return;
      }
      throw error;
    }
    this.pendingIdToken = idToken;
    await this.exchange({});
  }

  /** Si se puede dejar de esperar a Google: solo donde se abre en otro programa. */
  get canCancelSignIn(): boolean {
    return this.identity.cancel !== undefined;
  }

  async cancelSignIn(): Promise<void> {
    await this.identity.cancel?.();
  }

  /** Primer acceso de un dueño: registra su negocio y entra a él. */
  async registerBusiness(business: BusinessRegistration): Promise<void> {
    await this.exchange({ business });
  }

  /** Quien pertenece a varios negocios elige a cuál entrar. */
  async selectBusiness(tenantId: string): Promise<void> {
    await this.exchange({ tenant_id: tenantId });
  }

  /** Con la sesión abierta, pasa a otro de sus negocios sin volver a pedir Google. */
  async switchBusiness(tenantId: string): Promise<void> {
    await this.switchTo({ tenant_id: tenantId });
  }

  /** Con la sesión abierta, registra otro negocio y entra a él como propietario. */
  async addBusiness(business: BusinessRegistration): Promise<void> {
    await this.switchTo({ business });
  }

  /** Cierra la sesión en la API, en Google y en este equipo. */
  async signOut(): Promise<void> {
    // Salir debe funcionar aunque la API no responda: aquí se borra todo de
    // cualquier forma y lo que falte se termina al volver a abrir la app.
    await this.closeOnServer();
    await this.identity.signOut().catch(() => undefined);
    await this.close();
  }

  /**
   * La base de la sesión que terminó se conservó con cambios sin subir: la
   * pantalla de acceso lo dice. Si ya se abrió otra sesión, no hay a quién decirlo.
   */
  reportKeptChanges(count: number): void {
    if (this.state.status === 'signedOut') {
      this.setState({ ...this.state, keptChanges: count });
    }
  }

  /** Cambia el perfil de la persona (nombre, foto o icono, portada, tema). */
  async updateProfile(changes: ProfileChanges): Promise<void> {
    const summary = await this.api.patch<SessionSummary>('/auth/me/', changes);
    if (this.state.status === 'signedIn') {
      this.setState({ status: 'signedIn', summary });
    }
  }

  /** Vuelve a leer el resumen de la sesión, por ejemplo al cambiar los datos del negocio. */
  async reloadSummary(): Promise<void> {
    const summary = await this.api.get<SessionSummary>('/auth/me/');
    if (this.state.status === 'signedIn') {
      this.setState({ status: 'signedIn', summary });
    }
  }

  /**
   * Enrola este equipo como dispositivo del negocio de la sesión y la liga a él.
   * La credencial, que la API entrega una sola vez, no pasa por el código de la
   * página en el navegador. Devuelve si la sesión quedó ligada: si no, el equipo
   * ya está enrolado y basta renovar la sesión.
   */
  async enrollDevice({ name, branchId, series }: DeviceEnrollment): Promise<boolean> {
    if (this.state.status !== 'signedIn') {
      throw new Error(t('auth.signInAgain'));
    }
    const businessId = this.state.summary.business.id;
    const body: Schemas['DeviceRequest'] = {
      name,
      branch_id: branchId,
      series,
      platform: this.storage.platform,
    };
    const device = await this.api.post<Schemas['Device']>('/devices/', body, {
      sessionCookie: this.usesCookie,
    });
    if (!this.usesCookie && device.id && device.credential) {
      await this.storage.writeDevice(businessId, {
        deviceId: device.id,
        credential: device.credential,
      });
    }
    return this.linkDevice();
  }

  /**
   * Renueva la sesión para que quede ligada al dispositivo de este equipo.
   * Devuelve si quedó ligada.
   */
  async linkDevice(): Promise<boolean> {
    await this.refresh();
    return this.state.status === 'signedIn' && this.state.summary.device !== null;
  }

  /** Abandona el registro o la elección de negocio y vuelve al inicio. */
  async cancelPendingSignIn(): Promise<void> {
    await this.identity.signOut().catch(() => undefined);
    await this.close();
  }

  private async exchange(extra: Partial<ExchangeRequest>): Promise<void> {
    if (!this.pendingIdToken) {
      throw new Error(t('auth.signInAgain'));
    }
    const body: ExchangeRequest = {
      id_token: this.pendingIdToken,
      device_credential: '',
      ...extra,
    };
    try {
      const grant = await this.api.post<SessionGrant>('/auth/exchange/', body, this.sessionRoute());
      this.pendingIdToken = null;
      await this.open(grant, ++this.turn);
    } catch (error) {
      if (error instanceof ApiError && error.code === REGISTRATION_REQUIRED) {
        this.setState({ status: 'registrationRequired' });
        return;
      }
      if (error instanceof ApiError && error.code === BUSINESS_SELECTION_REQUIRED) {
        this.setState({ status: 'businessSelectionRequired', businesses: businessesOf(error) });
        return;
      }
      throw error;
    }
  }

  /** La API cierra la sesión actual y abre otra en el negocio de destino. */
  private async switchTo(body: SwitchBusinessRequest): Promise<void> {
    const grant = await this.api.post<SessionGrant>('/auth/switch/', body, {
      sessionCookie: this.usesCookie,
    });
    await this.open(grant, ++this.turn);
  }

  private get usesCookie(): boolean {
    return this.storage.transport === 'cookie';
  }

  /** Opciones de una ruta de sesión: pública y, en el navegador, con su cookie. */
  private sessionRoute(): RequestOptions {
    return { authenticated: false, sessionCookie: this.usesCookie };
  }

  /**
   * Cierra la sesión en la API. Si no se pudo y la sesión vive en una cookie,
   * deja la marca para terminarlo después: la app no puede borrar esa cookie.
   */
  private async closeOnServer(): Promise<void> {
    if (!this.usesCookie) {
      if (this.accessToken) {
        await this.api.post('/auth/logout/').catch(() => undefined);
      }
      return;
    }
    try {
      await this.api.post('/auth/logout/', undefined, this.sessionRoute());
      await this.storage.setSignOutPending(false);
    } catch {
      await this.storage.setSignOutPending(true);
    }
  }

  private async renew(): Promise<boolean> {
    if (!this.usesCookie && !this.refreshToken) {
      return false;
    }
    const wasRestoring = this.state.status === 'restoring';
    // La renovación sigue a la sesión vigente: si mientras espera se cierra o se
    // abre otra, su respuesta ya no cuenta.
    const turn = this.turn;
    try {
      const grant = await this.api.post<SessionGrant>(
        '/auth/refresh/',
        this.usesCookie ? {} : { refresh_token: this.refreshToken },
        this.sessionRoute(),
      );
      // Un fallo del almacén seguro lo resuelve `open`: cierra la sesión y avisa.
      return await this.open(grant, turn);
    } catch (error) {
      if (turn === this.turn) {
        await this.renewalFailed(error, wasRestoring);
      }
      return false;
    }
  }

  private async renewalFailed(error: unknown, wasRestoring: boolean): Promise<void> {
    if (error instanceof ApiError) {
      // La API ya no reconoce la sesión: venció o se cerró desde otro lado. En
      // el navegador, al abrir la app, lo normal es que nunca la hubo: no se avisa.
      const neverSignedIn = this.usesCookie && wasRestoring;
      await this.close(neverSignedIn ? undefined : t('auth.sessionExpired'));
      return;
    }
    // Sin respuesta válida de la API, la sesión guardada se conserva para el siguiente intento.
    if (this.state.status !== 'restoring') {
      return;
    }
    // Solo un fallo de comunicación abre con el resumen guardado (nunca en el navegador); con
    // cualquier otro error, o sin resumen, la app espera a iniciar sesión.
    const summary = error instanceof NetworkError ? this.savedSummary : null;
    this.setState(
      summary
        ? { status: 'signedIn', summary }
        : { status: 'signedOut', notice: errorMessage(error) },
    );
  }

  /**
   * Abre la sesión que entregó la API, si su turno sigue vigente. Si el almacén
   * seguro no la pudo guardar, no la abre: cierra todo y avisa. Devuelve si quedó
   * abierta.
   */
  private async open(received: SessionGrant, turn: number): Promise<boolean> {
    if (turn !== this.turn) {
      // Llegó tarde: la sesión se cerró o se abrió otra mientras la API contestaba.
      return false;
    }
    const grant = await this.withSavedDevice(received);
    if (turn !== this.turn) {
      return false;
    }
    if (!this.usesCookie) {
      try {
        await this.storage.write(grant.refresh_token, grant.summary);
      } catch (error) {
        if (turn === this.turn) {
          await this.failStorage(error);
        }
        return false;
      }
    }
    await this.storage.setSignOutPending(false);
    if (turn !== this.turn) {
      // Otra sesión empezó a abrirse o a cerrarse mientras esta se guardaba: queda
      // la más reciente, la misma que el almacén guardó al final.
      return false;
    }
    // El token y el resumen cambian en el mismo instante: nada sale con el token
    // de un negocio mientras la app todavía cree estar en otro.
    this.accessToken = grant.access_token;
    if (!this.usesCookie) {
      this.refreshToken = grant.refresh_token;
    }
    this.savedSummary = null;
    this.setState({ status: 'signedIn', summary: grant.summary });
    return true;
  }

  /**
   * Fuera del navegador: si la sesión llegó sin dispositivo y este equipo está enrolado en
   * ese negocio, la liga a él antes de abrirla. Si la API ya no acepta la
   * credencial (el dispositivo se revocó) o no contesta, la sesión sigue sin
   * dispositivo: eso no impide entrar. En el navegador lo hace la API.
   */
  private async withSavedDevice(grant: SessionGrant): Promise<SessionGrant> {
    if (this.usesCookie || grant.summary.device) {
      return grant;
    }
    try {
      const saved = await this.storage.readDevice(grant.summary.business.id);
      if (!saved) {
        return grant;
      }
      const body: Schemas['DeviceAttachRequest'] = {
        device_id: saved.deviceId,
        device_credential: saved.credential,
      };
      return await this.api.post<SessionGrant>('/auth/device/', body, {
        accessToken: grant.access_token,
      });
    } catch (error) {
      if (
        error instanceof ApiError ||
        error instanceof NetworkError ||
        error instanceof StorageError
      ) {
        return grant;
      }
      throw error;
    }
  }

  /** El almacén seguro falló: la sesión se cierra con su aviso. Cualquier otro error sigue su curso. */
  private async failStorage(error: unknown): Promise<void> {
    if (!(error instanceof StorageError)) {
      throw error;
    }
    await this.close(t('auth.storageFailed'));
  }

  private async close(notice?: string): Promise<void> {
    this.turn += 1;
    this.accessToken = null;
    this.refreshToken = null;
    this.pendingIdToken = null;
    this.savedSummary = null;
    let closeNotice = notice;
    try {
      await this.storage.clear();
    } catch (error) {
      if (!(error instanceof StorageError)) {
        throw error;
      }
      closeNotice = t('auth.storageFailed');
    }
    this.setState({ status: 'signedOut', notice: closeNotice });
  }

  private setState(state: SessionState): void {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
