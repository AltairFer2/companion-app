const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

// En la web, PowerSync publica una versión hecha para React Native Web
// (condición `react-native-web`); la de navegador puro usa sintaxis que Metro no empaca.
config.resolver.unstable_conditionsByPlatform.web.push('react-native-web');

module.exports = withNativeWind(config, { input: './global.css' });
