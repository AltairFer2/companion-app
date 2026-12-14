/**
 * Convierte la paleta (`palette.json`) en variables CSS. Lo usan dos lectores:
 * `tailwind.config.js`, que las escribe en la hoja de estilos de la web, y
 * `ThemeProvider`, que en Android se las entrega a NativeWind con `vars()`.
 * Por eso es CommonJS: la configuración de Tailwind corre en Node.
 */
const palette = require('./palette.json');

const HEX_RADIX = 16;
const HEX_CHANNEL_STARTS = [1, 3, 5];
const HEX_CHANNEL_LENGTH = 2;

/**
 * «#B57BFF» → «181 123 255». Tailwind necesita los canales sueltos para poder
 * aplicar opacidades (`bg-primary/20`) sobre una variable.
 *
 * @param {string} hex
 * @returns {string}
 */
function hexToChannels(hex) {
  return HEX_CHANNEL_STARTS.map((start) =>
    Number.parseInt(hex.slice(start, start + HEX_CHANNEL_LENGTH), HEX_RADIX),
  ).join(' ');
}

/**
 * Variables de color de un tema: `{ '--color-primary': '181 123 255', ... }`.
 *
 * @param {'dark' | 'light'} theme
 * @returns {Record<string, string>}
 */
function colorVariables(theme) {
  return Object.fromEntries(
    Object.entries(palette[theme]).map(([token, hex]) => [`--color-${token}`, hexToChannels(hex)]),
  );
}

module.exports = { colorVariables, hexToChannels };
