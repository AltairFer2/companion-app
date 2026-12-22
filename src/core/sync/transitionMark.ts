import * as SecureStore from 'expo-secure-store';

import type { TransitionMark } from './database.types';
import { databaseBaseName } from './databaseKey';

const MARKS: readonly string[] = ['preparando', 'cifrada'] satisfies TransitionMark[];

/** La base cifrada a la que pasa una en claro: `…_<persona>.db` → `…_<persona>_cifrada.db`. */
export function encryptedFilename(dbFilename: string): string {
  return `${databaseBaseName(dbFilename)}_cifrada.db`;
}

/** Una marca por base, junto a su llave: `…_<persona>.db` → `…_<persona>_transition`. */
export function transitionMarkName(dbFilename: string): string {
  return `${databaseBaseName(dbFilename)}_transition`;
}

function isMark(entry: string): entry is TransitionMark {
  return MARKS.includes(entry);
}

/**
 * La marca de una base, o `null` si no tiene. Lanza si el almacén seguro falla
 * o guarda otra cosa: eso no es lo mismo que no tener marca, y quien la lee no
 * debe decidir nada con ello.
 */
export async function readMark(dbFilename: string): Promise<TransitionMark | null> {
  const saved = await SecureStore.getItemAsync(transitionMarkName(dbFilename));
  if (saved === null || isMark(saved)) {
    return saved;
  }
  throw new Error('La marca del paso a la base cifrada no se reconoce.');
}

/** Escribe la marca y confirma que quedó guardada: de ella depende qué base se entrega. */
export async function writeMark(dbFilename: string, mark: TransitionMark): Promise<void> {
  const name = transitionMarkName(dbFilename);
  await SecureStore.setItemAsync(name, mark);
  if ((await SecureStore.getItemAsync(name)) !== mark) {
    throw new Error('La marca del paso a la base cifrada no quedó guardada.');
  }
}

export function clearMark(dbFilename: string): Promise<void> {
  return SecureStore.deleteItemAsync(transitionMarkName(dbFilename));
}
