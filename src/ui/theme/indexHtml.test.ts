/**
 * `public/index.html` pinta el tema antes de que cargue la app, así que repite
 * a mano la clave de `localStorage` y los dos colores de fondo. Esta prueba
 * avisa si dejan de coincidir con el código.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { themeColor } from '../testing/tailwindTheme';
import { DEFAULT_THEME, THEME_STORAGE_KEY } from './theme.types';

const indexHtml = readFileSync(path.resolve(__dirname, '../../../public/index.html'), 'utf8');

describe('public/index.html', () => {
  it('lee la misma clave con la que la app guarda el tema', () => {
    expect(indexHtml).toContain(`localStorage.getItem('${THEME_STORAGE_KEY}')`);
  });

  it('arranca en el tema de fábrica', () => {
    expect(indexHtml).toContain(`<html lang="%LANG_ISO_CODE%" class="${DEFAULT_THEME}">`);
    expect(indexHtml).toContain(`var theme = '${DEFAULT_THEME}';`);
  });

  it('pinta el fondo de cada tema con el color de la paleta', () => {
    const firstPaint = indexHtml.toLowerCase().replaceAll(/\s+/g, ' ');

    expect(firstPaint).toContain(
      `html { background-color: ${themeColor('background', 'dark').toLowerCase()};`,
    );
    expect(firstPaint).toContain(
      `html.light { background-color: ${themeColor('background', 'light').toLowerCase()};`,
    );
  });

  it('conserva los marcadores que Expo sustituye al exportar', () => {
    expect(indexHtml).toContain('%LANG_ISO_CODE%');
    expect(indexHtml).toContain('%WEB_TITLE%');
    expect(indexHtml).toContain('<div id="root"></div>');
  });
});
