type ClassValue = string | false | null | undefined;

/** Une clases de Tailwind descartando los valores vacíos. */
export function cx(...values: ClassValue[]): string {
  return values.filter(Boolean).join(' ');
}
