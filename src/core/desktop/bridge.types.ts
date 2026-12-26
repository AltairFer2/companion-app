/** Lo que la app de escritorio ofrece y el navegador no puede hacer. */
export interface DesktopBridge {
  /** La versión instalada de la app de escritorio. */
  shellVersion(): Promise<string>;
}
