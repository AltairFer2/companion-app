import { es } from './es';

/** Diccionario de un idioma. Otro idioma debe traer exactamente las mismas claves que `es`. */
export type Messages = Record<keyof typeof es, string>;

export type TranslationKey = keyof typeof es;

/** Nombres de los marcadores `{nombre}` que aparecen en un mensaje. */
type PlaceholderNames<Message extends string> =
  Message extends `${string}{${infer Name}}${infer Rest}` ? Name | PlaceholderNames<Rest> : never;

type MessageParams<Key extends TranslationKey> = Record<
  PlaceholderNames<(typeof es)[Key]>,
  string | number
>;

/** Los parámetros son obligatorios solo cuando el mensaje tiene marcadores. */
type TranslateArgs<Key extends TranslationKey> = [PlaceholderNames<(typeof es)[Key]>] extends [
  never,
]
  ? []
  : [params: MessageParams<Key>];

const PLACEHOLDER_PATTERN = /\{(\w+)\}/g;

/**
 * Devuelve el texto de una clave del diccionario, sustituyendo los marcadores
 * `{nombre}` por los valores recibidos. Una clave inexistente o un parámetro
 * faltante no compilan.
 */
export function t<Key extends TranslationKey>(key: Key, ...args: TranslateArgs<Key>): string {
  const message: string = es[key];
  const params: Record<string, string | number> | undefined = args[0];
  if (!params) {
    return message;
  }
  return message.replace(PLACEHOLDER_PATTERN, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  );
}
