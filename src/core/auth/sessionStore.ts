import type {
  ApiClient,
  BusinessRegistration,
  ExchangeRequest,
  NamedReference,
  ProfileChanges,
  RequestOptions,
  SessionGrant,
  SessionSummary,
  SwitchBusinessRequest,
  TokenSource,
} from '@/core/api';
import { ApiError, createApiClient, errorMessage } from '@/core/api';
import { t } from '@/core/i18n';

import type { IdentityProvider } from './identity.types';
import { SignInCancelledError } from './identity.types';
import type { TokenStorage } from './tokenStorage.types';

/** Códigos con los que la API pide un paso más antes de abrir la sesión. */
const REGISTRATION_REQUIRED = 'registro_requerido';
const BUSINESS_SELECTION_REQUIRED = 'seleccion_de_negocio_requerida';

export type SessionState =
  /** Al abrir la app, mientras se intenta recuperar la sesión guardada. */
  | { status: 'restoring' }
  | { status: 'signedOut'; notice?: string }
  /** La persona ya se identificó con Google pero no pertenece a ningún negocio. */
  | { status: 'registrationRequired' }
  /** La persona pertenece a varios negocios y debe elegir a cuál entrar. */
  | { status: 'businessSelectionRequired'; businesses: NamedReference[] }
  | { status: 'signedIn'; summary: SessionSummary };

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
 * almacén seguro en Android; en el navegador viaja en una cookie que este
 * código nunca ve.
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

  /** Al abrir la app: recupera la sesión con el token de renovación guardado. */
  async restore(): Promise<void> {
    if (await this.storage.isSignOutPending()) {
      // La última vez se salió sin red: primero se termina de cerrar esa sesión.
      await this.closeOnServer();
      this.setState({ status: 'signedOut' });
      return;
    }
    this.refreshToken = await this.storage.read();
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
      await this.open(grant);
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
    await this.open(grant);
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
    try {
      const grant = await this.api.post<SessionGrant>(
        '/auth/refresh/',
        this.usesCookie ? {} : { refresh_token: this.refreshToken },
        this.sessionRoute(),
      );
      await this.open(grant);
      return true;
    } catch (error) {
      if (error instanceof ApiError) {
        // La API ya no reconoce la sesión: venció o se cerró desde otro lado. En
        // el navegador, al abrir la app, lo normal es que nunca la hubo: no se avisa.
        const neverSignedIn = this.usesCookie && wasRestoring;
        await this.close(neverSignedIn ? undefined : t('auth.sessionExpired'));
        return false;
      }
      // Sin red no se pierde la sesión guardada: se conserva para el siguiente intento.
      if (this.state.status === 'restoring') {
        this.setState({ status: 'signedOut', notice: errorMessage(error) });
      }
      return false;
    }
  }

  private async open(grant: SessionGrant): Promise<void> {
    if (!this.usesCookie) {
      await this.storage.write(grant.refresh_token);
    }
    await this.storage.setSignOutPending(false);
    // El token y el resumen cambian en el mismo instante: nada sale con el token
    // de un negocio mientras la app todavía cree estar en otro.
    this.accessToken = grant.access_token;
    if (!this.usesCookie) {
      this.refreshToken = grant.refresh_token;
    }
    this.setState({ status: 'signedIn', summary: grant.summary });
  }

  private async close(notice?: string): Promise<void> {
    this.accessToken = null;
    this.refreshToken = null;
    this.pendingIdToken = null;
    await this.storage.clear();
    this.setState({ status: 'signedOut', notice });
  }

  private setState(state: SessionState): void {
    this.state = state;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
