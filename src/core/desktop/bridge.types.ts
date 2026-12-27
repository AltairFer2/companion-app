/** Un almacén seguro del equipo. Tiene la forma de `expo-secure-store`, el de Android. */
export interface SecretStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/** Lo que la app de escritorio ofrece y el navegador no puede hacer. */
export interface DesktopBridge {
  /** Abre el retorno local del inicio de sesión y entrega su dirección. */
  openCallback(): Promise<string>;
  /**
   * Abre la página de acceso en el navegador del sistema y espera su regreso, con ese
   * `state`. Entrega los datos con que volvió, o `null` si se canceló o tardó de más.
   */
  waitForCallback(url: string, state: string): Promise<string | null>;
  /** Deja de esperar al navegador. */
  cancelCallback(): Promise<void>;
  /** Lo que se guarda cifrado con DPAPI: solo lo abre la misma cuenta de Windows. */
  readonly secrets: SecretStore;
  /** La versión instalada de la app de escritorio. */
  shellVersion(): Promise<string>;
}
