import type { Authenticator } from '@powersync/common';

import type { ApiClient, Schemas } from '@/core/api';

export type SyncToken = Schemas['SyncToken'];

const TOKEN_PATH = '/sync/token/';

/**
 * La sesión ya no es del dueño de la base (cambió de negocio): lo de esta base
 * no sale con el token de otro negocio.
 */
export class SessionChangedError extends Error {
  constructor() {
    super('La sesión cambió de negocio: esta base espera a que vuelva su dueño.');
    this.name = 'SessionChangedError';
  }
}

/**
 * Pide a la API el token con que el dispositivo se conecta a PowerSync. Lo
 * guarda solo en memoria y pide otro cuando PowerSync avisa que va a vencer.
 * Solo lo entrega mientras la sesión sea del dueño de la base (`ownsSession`).
 */
export class ApiAuthenticator implements Authenticator {
  private pending: Promise<SyncToken> | null = null;

  constructor(
    private readonly api: ApiClient,
    private readonly ownsSession: () => boolean = () => true,
  ) {}

  /** El token vigente con la dirección de PowerSync, que la API entrega junto. */
  token(): Promise<SyncToken> {
    if (!this.ownsSession()) {
      this.pending = null;
      return Promise.reject(new SessionChangedError());
    }
    this.pending ??= this.api
      .post<SyncToken>(TOKEN_PATH, undefined, { retryIf: this.ownsSession })
      .catch((error: unknown) => {
        this.pending = null;
        throw error;
      });
    return this.pending;
  }

  async resolveCredentials(): Promise<string> {
    return (await this.token()).token;
  }

  invalidateCredentials(): void {
    this.pending = null;
  }
}
