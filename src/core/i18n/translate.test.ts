import { es } from './es';
import { t } from './translate';

describe('t', () => {
  it('devuelve el texto de la clave', () => {
    expect(t('common.cancel')).toBe('Cancelar');
  });

  it('sustituye los marcadores con los parámetros', () => {
    expect(t('dataTable.pageOf', { page: 2, pageCount: 7 })).toBe('Página 2 de 7');
  });

  it('sustituye un marcador de texto', () => {
    expect(t('config.missingVariable', { name: 'EXPO_PUBLIC_API_URL' })).toContain(
      'Falta la variable de entorno EXPO_PUBLIC_API_URL.',
    );
  });

  it('no compila con una clave inexistente ni sin los parámetros que pide el mensaje', () => {
    // Estas llamadas solo existen para que `tsc` las revise: si alguna dejara
    // de ser un error de tipos, `@ts-expect-error` haría fallar `npm run typecheck`.
    const typeOnlyChecks = () => {
      // @ts-expect-error la clave no existe en el diccionario
      t('clave.inexistente');
      // @ts-expect-error el mensaje pide `page` y `pageCount`
      t('dataTable.pageOf');
      // @ts-expect-error falta `pageCount`
      t('dataTable.pageOf', { page: 1 });
      // @ts-expect-error el mensaje no lleva parámetros
      t('common.cancel', { sobra: 1 });
    };

    expect(typeOnlyChecks).toBeInstanceOf(Function);
  });
});

describe('es', () => {
  it('no deja textos vacíos', () => {
    const emptyKeys = Object.entries(es)
      .filter(([, message]) => message.trim() === '')
      .map(([key]) => key);

    expect(emptyKeys).toEqual([]);
  });
});
