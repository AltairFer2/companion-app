/** Un almacén seguro del equipo. Tiene la forma de `expo-secure-store`, el de Android. */
export interface SecretStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/** Ancho del papel de la impresora de tickets, en milímetros. */
export type PaperWidth = 58 | 80;

/** Un renglón ya armado: cabe en el papel y solo trae letras que la impresora tiene. */
export interface TicketLine {
  text: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  /** Letra del doble de alto. No cambia cuántas caben en el renglón. */
  tall?: boolean;
}

export interface Ticket {
  width: PaperWidth;
  lines: readonly TicketLine[];
}

/**
 * La impresora de tickets. Siempre se le dice cuál usar: nunca recurre a la
 * predeterminada de Windows. Todo lo que falla llega como `PrintError`.
 */
export interface TicketPrinter {
  /** Los nombres de las impresoras que tiene Windows. */
  list(): Promise<string[]>;
  /** Termina cuando la cola de Windows recibe el ticket, no cuando sale el papel. */
  print(printer: string, ticket: Ticket): Promise<void>;
  /** Abre el cajón conectado a esa impresora. */
  openDrawer(printer: string): Promise<void>;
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
  readonly ticketPrinter: TicketPrinter;
  /** La versión instalada de la app de escritorio. */
  shellVersion(): Promise<string>;
}
