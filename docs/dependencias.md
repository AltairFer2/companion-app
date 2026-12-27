# Dependencias

Cada dependencia directa de `package.json`, con su versión exacta, para qué está y qué se haría sin ella. Las versiones están fijadas sin `^` ni `~` (`.npmrc` trae `save-exact=true`). Quien agregue una dependencia agrega aquí su fila.

Última revisión: 2026-12-26 (Tauri, `windows` y `serde` para el escritorio), con Node 24 en el CI y npm 11.6.

## Cómo se eligieron las versiones

- **Expo SDK 58** (`expo` 58.1.3) es el SDK estable más reciente a la fecha. Todo lo que Expo fija para ese SDK se instaló con la versión que Expo indica; `npx expo install --check` responde «Dependencies are up to date».
- Lo que Expo no fija (NativeWind, Tailwind, husky, Prettier, `@types/node`, las utilidades de pruebas) se instaló en su última versión estable compatible, comprobada ejecutando el proyecto.

## De ejecución

| Paquete | Versión | Para qué | Alternativa sin dependencia |
|---------|---------|----------|-----------------------------|
| `expo` | 58.1.3 | Plataforma base: CLI, Metro, configuración (`app.config.ts`) y módulos nativos. Decisión fija del repositorio. | React Native sin Expo: habría que mantener a mano el proyecto nativo, el empaquetado web y las actualizaciones. |
| `expo-router` | 58.1.0 | Rutas por archivos en `app/`, iguales en Android y web. Decisión fija del repositorio. | React Navigation configurado a mano, con enlaces profundos y rutas web por cuenta propia. |
| `react` | 19.3.0 | Biblioteca de interfaz. La versión la fija Expo SDK 58. | Ninguna: es la base del proyecto. |
| `react-native` | 0.88.2 | Interfaz nativa en Android. La versión la fija Expo SDK 58. | Ninguna: es la base del proyecto. |
| `react-dom` | 19.3.0 | Monta la app en el navegador. Lo exige `react-native-web`. | Ninguna si se quiere web. |
| `react-native-web` | 0.21.4 | Dibuja los mismos componentes de React Native en web (y, más adelante, dentro de Tauri). | Escribir una segunda interfaz en HTML para web y escritorio. |
| `nativewind` | 4.2.7 | Aplica las clases de Tailwind en Android y en web. Decisión fija del repositorio; ver [NativeWind y Tailwind](#nativewind-y-tailwind). | `StyleSheet` con un objeto de tema propio: se pierde Tailwind y los puntos de quiebre habría que resolverlos a mano. |
| `react-native-reanimated` | 4.7.1 | Dependencia obligatoria (`peerDependency`) de NativeWind 4. Además mueve las animaciones de `src/ui` en Android (entradas de `Entrance` y la luz de `NeonFrame` y `NeonDivider`), en el hilo de la interfaz; ver [Tema y animaciones](#tema-y-animaciones). En Jest necesita su resolutor (`jest.config.js`). | La API `Animated` de React Native, que anima desde JavaScript salvo que se configure el controlador nativo en cada animación. |
| `react-native-worklets` | 0.13.0 | Dependencia obligatoria de Reanimated 4. El proyecto no la usa directamente. | Ninguna mientras se use Reanimated 4. |
| `react-native-safe-area-context` | 5.11.1 | Márgenes seguros (barra de estado, muesca, barra de gestos) en `Screen`, `AppShell` y `Modal`. También la exige Expo Router. | Márgenes fijos por plataforma, que fallan en equipos con muesca o navegación por gestos. |
| `react-native-screens` | 4.31.0 | Dependencia obligatoria de Expo Router: pantallas nativas para la navegación. | Ninguna mientras se use Expo Router. |
| `expo-constants` | 58.0.16 | Dependencia obligatoria de Expo Router. | Ninguna mientras se use Expo Router. |
| `expo-linking` | 58.0.17 | Dependencia obligatoria de Expo Router: enlaces profundos con el esquema `companionmitsu`. | Ninguna mientras se use Expo Router. |
| `expo-status-bar` | 58.0.6 | Barra de estado con iconos que contrastan con el tema activo (claros sobre el oscuro, oscuros sobre el claro). La dibuja `ThemeProvider`. | `StatusBar` de React Native, con ajustes por plataforma a mano. |
| `@expo/vector-icons` | 15.1.1 | Iconos (Material Community Icons) detrás del componente `Icon` de `src/ui`. | Dibujar cada icono como SVG propio, lo que además pediría `react-native-svg`. |
| `expo-font` | 58.0.12 | Carga la fuente de iconos. La exige `@expo/vector-icons`. | Ninguna mientras se usen esos iconos. |
| `@tanstack/react-query` | 5.108.7 | Caché de lo que se pide a la API: listas, detalle, invalidación al guardar y reintentos. Decisión fija del repositorio. | Guardar a mano en cada pantalla el estado de carga, error y datos, y decidir cuándo volver a pedirlos. |
| `@tauri-apps/api` | 2.13.0 | Llama a los comandos de la app de escritorio desde el puente `src/core/desktop`, el único que puede importarla (regla de ESLint). Se carga solo dentro de la ventana de Tauri. Licencia Apache-2.0 o MIT. | Usar `window.__TAURI_INTERNALS__`, que Tauri no documenta y puede cambiar sin aviso. |
| `react-hook-form` | 7.93.0 | Estado de los formularios genéricos de `src/resources`, incluidas las listas de renglones (variantes). Decisión fija del repositorio. | Un `useState` por campo y la validación escrita a mano en cada formulario. |
| `zod` | 4.6.7 | Valida el formulario con un esquema armado desde la configuración de campos. Decisión fija del repositorio. | Funciones de validación propias por tipo de campo. |
| `@hookform/resolvers` | 7.0.16 | Conecta el esquema de zod con react-hook-form. | Escribir ese puente a mano. |
| `firebase` | 13.5.0 | Inicio de sesión con Google en web y escritorio (ventana de Firebase Auth) y conexión al emulador en `dev`. En Android cambia el token del selector de Google (o el de la cuenta de prueba del emulador) por el de Firebase con `signInWithCredential`. Solo se importa en `src/core/auth/identity.web.ts` y `src/core/auth/identity.ts`. | Implementar a mano el flujo OAuth de Google y la emisión del token de identidad, que es justo lo que Firebase ya resuelve. |
| `@react-native-google-signin/google-signin` | 17.0.0 | Selector de cuentas de Google del sistema en Android (ADR 0002 de companion-api): entrega el token de Google de la cuenta elegida, que `firebase` cambia por el de Firebase. Es la versión que instala `npx expo install`. Licencia MIT; se usa la API original (`GoogleSignin`), la del paquete público y gratuito, no la de pago. Su plugin de Expo toma `google-services.json`, que no se sube: se indica con `GOOGLE_SERVICES_JSON` al generar `android/`. Es un módulo nativo: pide una compilación de desarrollo. Solo se importa en `src/core/auth/identity.ts`; la web no lo carga. En Jest se simula (`jest.setup.ts`). **Sin comprobar en un dispositivo.** | Lanzar a mano el inicio de sesión de Google Play Services con un módulo nativo propio, o abrir el navegador del sistema con OAuth y PKCE, que en Android da una experiencia peor que el selector del sistema. |
| `expo-image-picker` | 58.0.10 | Abre el selector de fotos del sistema en Android para `ImageField` (foto de perfil, portada, logotipo, imagen de producto). Versión que fija Expo SDK 58. Solo se usa la galería. El plugin se configura sin micrófono, y eso además lo bloquea para toda la app (`app.config.ts`). Desde la 6.4 ya no bloquea la cámara: ese bloqueo también vale para toda la app y dejaba sin permiso al lector de códigos (`expo-camera`). Solo se importa en `src/ui/forms/ImageField.tsx`; en web el campo usa un `<input type="file">` y no carga este paquete. **Sin comprobar en un dispositivo.** | Escribir un módulo nativo propio que lance el selector de fotos de Android: React Native no trae ninguno. |
| `expo-camera` | 58.0.15 | Lee códigos de barras con la cámara integrada del teléfono o la tableta Android para agregar productos al carrito desde Productos (6.4). Es el paquete oficial de Expo para la cámara y la versión que fija Expo SDK 58; React Native no trae cámara ni lector. Licencia MIT. Solo se importa en `src/ui/scanner/CameraScanner.tsx`; en web ese componente tiene su mitad `.web.tsx`, que no carga el paquete: ahí se usa un lector conectado como teclado, sin dependencia. Se usa solo la vista previa con `onBarcodeScanned`: no se toman fotos, no se graba y no se guarda ni se envía ninguna imagen. El plugin se configura sin micrófono (`recordAudioAndroid: false`); pide únicamente el permiso `CAMERA`. Con él npm instala tres paquetes más, los tres MIT y solo para su mitad web, que la app no usa: `barcode-detector` 3.2.6, `zxing-wasm` 3.1.9 y `@types/emscripten` 1.41.6. En Android compila con CameraX 1.6.0 y con ML Kit de Google, `com.google.mlkit:barcode-scanning` 17.3.0, que trae el modelo dentro de la app y descifra el código en el dispositivo; ML Kit no es código abierto: se usa sin costo bajo las condiciones de Google, que dicen que las imágenes se procesan en el dispositivo y que la biblioteca puede enviar a Google medidas de su propio uso. También arrastra dos componentes de Google Play que la app no llama: el lector de pantalla completa (`play-services-code-scanner` 16.1.0) y el escáner de documentos (`play-services-mlkit-document-scanner` 16.0.0-beta1). Agrega código nativo: hace falta regenerar la carpeta `android/` desde cero y compilar de nuevo. **Comprobado en parte en una tableta Samsung SM-T220 con Android 14: permiso, vista previa y lectura de Code 128. Sin comprobar en un teléfono.** | Escribir un módulo nativo propio con CameraX y un decodificador de códigos, o no leer con la cámara en Android y pedir un lector externo. |
| `expo-document-picker` | 58.0.5 | Abre el selector de documentos del sistema en Android para `FileButton`, con el que se elige el Excel o CSV que se importa de otro sistema (Aronium, Eleventa, SICAR). Versión que fija Expo SDK 58. No pide permisos: el sistema solo entrega el archivo elegido. Solo se importa en `src/ui/forms/FileButton.tsx`; en web el botón usa un `<input type="file">` y no carga este paquete. **Sin comprobar en un dispositivo.** | Escribir un módulo nativo propio que lance el selector de documentos de Android: React Native no trae ninguno. |
| `expo-secure-store` | 58.0.4 | Guarda cifrados en el almacén de llaves de Android el token de renovación y el resumen de la sesión sin el correo (5.6). También guarda ahí, en otra entrada por entorno, una copia de las unidades de medida públicas, para nombrarlas y ofrecerlas al abrir sin conexión. Desde la 6.5 guarda además, en una entrada por negocio que no se borra al cerrar sesión, la credencial del dispositivo enrolado para vender; esto último solo está cubierto por pruebas automáticas. Versión que fija Expo SDK 58. Comprobado en el HONOR el 2026-12-20. | Guardarlo en claro en el almacenamiento de la app, lo que no es aceptable para un token de sesión. |
| `expo-crypto` | 58.0.9 | Genera con `getRandomBytesAsync(32)` la llave de 32 bytes de cada base local cifrada con SQLCipher en Android (5.7, ADR 0005 de companion-api), con el generador seguro del sistema (`SecureRandom`); la llave se guarda con `expo-secure-store`. Versión que fija Expo SDK 58, autorizada por el propietario el 2026-12-20. Licencia MIT, sin dependencias propias. Solo se importa en `src/core/sync/databaseKey.ts`, y solo se usa con `EXPO_PUBLIC_LOCAL_DB_ENCRYPTION=sqlcipher` en `dev` y en una compilación de prueba aparte; la instalación principal no la usa. En Jest se simula en su prueba. Comprobado en el HONOR el 2026-12-20 con la compilación de prueba `com.mitsu.companion.cifrada2`: cada base nueva recibió su llave, y al cerrar sesión con la cola vacía se borraron la base y su llave. La compilación normal (`com.mitsu.companion`) compila con el módulo y sin SQLCipher. | Ninguna segura: la app no tiene otra fuente de bytes aleatorios en JavaScript (sus ids salen del `uuid()` de SQLite) y `Math.random` no sirve para llaves. |
| `expo-file-system` | 58.0.18 | Comprueba que el archivo de una base local no existe antes de crearle una llave de SQLCipher (5.7, ADR 0005 de companion-api). Si op-sqlite no puede abrir el archivo, SQLite da el mismo error cuando falta que cuando existe y no se deja abrir. Por eso la app busca el nombre en la lista de la carpeta de bases, que sí distingue los dos casos. Se lista con `readDirectoryAsync` de `expo-file-system/legacy` porque, si Android no puede listar la carpeta, lanza un error; `Directory.list()` entrega una lista vacía y el archivo contaría como ausente. `File.exists` tampoco sirve: responde `false` también cuando no hay permiso de lectura. Desde el 2026-12-21 también borra, con `File.delete()`, los archivos de una base cifrada que se descarta o de la base en claro ya retirada, en el paso a la base cifrada (ADR 0005): `deleteAsync` no sirve ahí, porque pide permiso sobre `archivo/..` y Android solo lo concede dentro de `files/` y `cache/`; después del borrado se lista la carpeta para comprobarlo. Versión que fija Expo SDK 58 y que ya venía con `expo`: su código nativo ya estaba en el APK, así que no crece. Autorizada por el propietario el 2026-12-20. Licencia MIT. Solo se importa en `src/core/sync/databaseFile.ts`, y solo se usa con `EXPO_PUBLIC_LOCAL_DB_ENCRYPTION=sqlcipher` en `dev`. En Jest se simula en su prueba. | Ninguna: React Native no trae una forma de listar carpetas, y op-sqlite solo devuelve el mensaje de SQLite, sin el código del sistema. |
| `@powersync/common` | 2.5.1 | Núcleo del SDK de PowerSync: esquema local (`Table`, `Schema`), cola de cambios y tipos que usa `src/core/sync`. Licencia Apache-2.0. Ver [PowerSync](#powersync). | Escribir a mano la réplica parcial de PostgreSQL, la cola de cambios y su reintento: es lo que la fase 5 pide no reinventar. |
| `@powersync/web` | 2.7.2 | La base local en el navegador (SQLite en WebAssembly sobre IndexedDB) y la conexión con el servicio desde un worker. Solo se importa en `src/core/sync/database.web.ts`. Licencia Apache-2.0. | Ninguna razonable: habría que compilar SQLite a WebAssembly y escribir la sincronización. |
| `@powersync/shared-internals` | 1.6.1 | Dependencia obligatoria (`peerDependency`) de `@powersync/web`. El proyecto no la usa directamente. Licencia Apache-2.0. | Ninguna mientras se use `@powersync/web`. |
| `@powersync/react-native` | 2.4.4 | La base local en Android. Solo se importa en `src/core/sync/database.ts`. Licencia Apache-2.0. **Sin comprobar en un dispositivo.** | Ninguna razonable, por lo mismo que en web. |
| `@op-engineering/op-sqlite` | 18.2.5 | SQLite nativo que usa `@powersync/react-native` (su `peerDependency` pide `>=17.1 <19`). Es un módulo nativo: no corre en Expo Go, pide una compilación de desarrollo. Licencia MIT. **Sin comprobar en un dispositivo.** | Ninguna mientras se use `@powersync/react-native`. |

## De desarrollo

| Paquete | Versión | Para qué | Alternativa sin dependencia |
|---------|---------|----------|-----------------------------|
| `typescript` | 6.0.3 | TypeScript estricto y `npm run typecheck`. Es la versión que Expo SDK 58 indica. | Ninguna: es decisión fija del repositorio. |
| `@types/react` | 19.3.3 | Tipos de React. | Ninguna con TypeScript. |
| `@types/node` | 24.19.5 | Tipos de Node para las pruebas que usan `child_process` y `path`. Sigue la versión mayor de Node del proyecto (24). | Declarar esos tipos a mano. |
| `@types/jest` | 30.0.0 | Tipos de `describe`, `it` y `expect`. | Importar todo desde `@jest/globals` en cada prueba. |
| `tailwindcss` | 3.4.19 | Compila las clases del tema definido en `tailwind.config.js`. Es la versión que pide NativeWind 4. | Ninguna mientras se use NativeWind 4. |
| `eslint` | 9.39.5 | Lint y las reglas de arquitectura (`eslint.config.js`). Versión que indica Expo SDK 58. | Revisar las reglas a mano en cada cambio. |
| `eslint-config-expo` | 58.0.4 | Reglas base de Expo para React, React Native y TypeScript. | Armar y mantener la configuración regla por regla. |
| `prettier` | 3.10.3 | Formato único del código (`npm run format`); `npm run lint` comprueba que se respete. | Formato a mano, con diferencias de estilo en cada revisión. |
| `jest` | 30.5.2 | Motor de pruebas. Versión que indica Expo SDK 58. | El ejecutor de pruebas de Node, sin soporte para React Native. |
| `jest-expo` | 58.0.16 | Configuración de Jest para Expo; se usa `jest-expo/android`. | Configurar a mano transformaciones y simulaciones de los módulos nativos. |
| `@react-native/jest-preset` | 0.88.2 | Configuración de Jest de React Native 0.88, que `jest-expo` necesita instalada. | Ninguna mientras se use `jest-expo`. |
| `@testing-library/react-native` | 14.1.1 | Pruebas de componentes por rol, etiqueta y texto, como los usa una persona. | Recorrer a mano el árbol que devuelve el renderizador de pruebas. |
| `test-renderer` | 1.3.3 | Renderizador que exige `@testing-library/react-native` 14. | Ninguna mientras se use esa biblioteca. |
| `@tauri-apps/cli` | 2.13.1 | Compila la app de escritorio (`npm run desktop:build`) y, en la 8.12, su instalador. Su versión mayor y menor es la del crate `tauri`. Licencia Apache-2.0 o MIT. | `cargo build` con las opciones internas de Tauri escritas a mano, y sin instalador. |
| `husky` | 9.1.7 | Corre lint y tipos antes de cada commit (`.husky/pre-commit`). | Un hook escrito a mano en `.git/hooks`, que no se versiona ni se comparte. |

Herramientas que se corren con `npx` y **no** se instalan en el proyecto:

- `openapi-typescript` 7.13.0 (`npm run api:types`): genera los tipos del contrato. No se instala porque pide TypeScript 5 como dependencia par y el proyecto usa TypeScript 6; con `npx` trae el suyo y no hay conflicto.
- `firebase-tools` 15.39.0 (`npm run emulator`): levanta el emulador de Firebase Auth. Es una herramienta pesada que solo se usa en `dev`.

## Escritorio (Rust)

Los crates directos de `desktop/src-tauri/Cargo.toml`, con su versión exacta. `Cargo.lock` fija también los indirectos y sí se sube. La versión de Rust la fija `desktop/rust-toolchain.toml`.

| Crate | Versión | Licencia | Para qué | Alternativa sin dependencia |
|-------|---------|----------|----------|-----------------------------|
| `tauri` | 2.13.1 | Apache-2.0 o MIT | La ventana de Windows que abre la build web con WebView2 y el paso de comandos con sus permisos. Decisión fija del repositorio. La 3 está en alfa. | Programar a mano la ventana, WebView2 y su seguridad. |
| `tauri-build` | 2.8.1 | Apache-2.0 o MIT | Prepara la compilación: permisos, icono y datos del programa. Es la que corresponde a `tauri` 2.13.1. | Ninguna mientras se use `tauri`. |
| `serde` | 1.0.230 | Apache-2.0 o MIT | Lee el ticket que manda la app y entrega los errores de la impresora con su código. Es la versión que `tauri` ya trae: no descarga nada nuevo. | Leer y escribir ese JSON a mano. |
| `windows` | 0.62.2 | Apache-2.0 o MIT | Las llamadas a Windows, de Microsoft: DPAPI para cifrar la sesión y la credencial del dispositivo, abrir el navegador del sistema al iniciar sesión, y la cola de impresión para los tickets y el cajón. Es la versión que `tauri` ya trae: no descarga nada nuevo. | Declarar a mano esas funciones de Windows, o un crate de terceros para cada cosa. |

## NativeWind y Tailwind

**Decisión:** NativeWind **4.2.7** (estable) con Tailwind CSS **3.4.19**, sobre Expo SDK 58.

**Por qué no la 5:** NativeWind 5 sigue en versión preliminar (5.0.0-rc.2), pide Tailwind 4 y `react-native-css` 4.0.0-rc.1, y su propia documentación dice que no está pensada para producción. Se prefirió la estable.

**El riesgo:** la documentación de NativeWind 4.2.7 anuncia soporte hasta Expo SDK 57 y no menciona el 58. Por eso la compatibilidad se comprobó ejecutando el proyecto:

| Comprobación | Resultado |
|--------------|-----------|
| `npx expo export --platform web` | Correcto. La muestra se abrió en Chrome a 1280 px y a 400 px sin errores ni advertencias en consola. |
| `npx expo export --platform android` (solo el paquete de JavaScript, sin compilar la app nativa) | Correcto: genera el paquete Hermes. |
| `src/ui/theme/nativeStyles.test.tsx` | Correcto. Compila el CSS del proyecto para Android y comprueba, con el motor de estilos nativo de NativeWind sobre React Native 0.88, que las clases se traducen a los estilos esperados (color, alto mínimo, tipografía, punto de quiebre). |
| App corriendo en un teléfono Android | Correcto (2026-12-18). Compilación de depuración (`expo prebuild` y Gradle, arm64-v8a) en un HONOR JDY-LX3 con Android 16: arranca sin errores en la pantalla de inicio de sesión y, medidas en las capturas frente a Chrome, las clases dan el mismo alto (56 dp) y margen (42 dp) del botón, y los mismos colores exactos del botón, la tarjeta y la marca. Diferencias por diseño: la fuente del sistema en Android y el halo del fondo solo en web. El emulador de la PC no arranca por falta de aceleración por hardware. |

**Si fallara en el dispositivo:** la alternativa es pasar a NativeWind 5 (rc.2, que sus mantenedores sí probaron con SDK 58) junto con Tailwind 4. El cambio toca `tailwind.config.js`, `global.css`, `babel.config.js` y `metro.config.js`; los componentes de `src/ui` conservan sus clases.

**Cosas a saber de NativeWind 4 en este proyecto:**

- Todas las medidas del tema van en px. NativeWind convierte `rem` a 14 px en Android y el navegador usa 16 px.
- `darkMode: 'class'` es obligatorio: con el valor por omisión, la web falla al arrancar en modo desarrollo. El proyecto no usa variantes `dark:`; los dos temas se resuelven con variables de color.
- Las clases `animate-*` solo se usan con el prefijo `web:`. En Android, las animaciones de NativeWind siguen corriendo después de desmontar el componente (incidencia 1875), así que ahí anima Reanimated; ver [Tema y animaciones](#tema-y-animaciones).
- React Native 0.88 muestra una advertencia de obsolescencia de `ImageBackground` al cargar NativeWind (incidencia 1881). No afecta el funcionamiento.

## Tema y animaciones

**Dos temas, oscuro de fábrica.** Los colores viven en `src/ui/theme/palette.json` (un bloque `dark` y uno `light` con los mismos nombres). `tailwind.config.js` no guarda colores: cada uno es `rgb(var(--color-<nombre>) / <alpha-value>)`, así que una misma clase (`bg-surface`, `text-primary/40`) sirve en los dos temas.

- **Web y escritorio:** las variables salen en la hoja de estilos, con el tema oscuro en `:root` y el claro en `:root.light`. `ThemeProvider` cambia la clase de `<html>` y guarda la elección en `localStorage` con la clave `companion_theme` (solo esa preferencia; nunca datos de sesión). `public/index.html` aplica la clase antes del primer pintado para que no parpadee.
- **Android:** no hay hoja de estilos. `ThemeProvider` entrega las mismas variables con `vars()` de NativeWind a la vista raíz y todo lo que está debajo las hereda, ventanas modales incluidas. El tema vive en memoria; quien monta el proveedor lo sincroniza con el perfil.
- **No se usa** `colorScheme.set()` de NativeWind ni las variantes `dark:`: dependen del modo del sistema, y aquí el tema lo elige la persona.

**Animaciones.** Las de web son CSS (`keyframes` de `tailwind.config.js`) y siempre llevan `web:` y `motion-safe:`; `src/ui/theme/nativeStyles.test.tsx` comprueba que ninguna llegue al CSS de Android. Las de Android las mueve Reanimated en el hilo de la interfaz y respetan el ajuste del sistema «reducir movimiento». Los componentes con animación tienen dos archivos (`NeonFrame.tsx` y `NeonFrame.web.tsx`), igual que `identity.ts` y `identity.web.ts`.

**Sin dependencia de SVG.** El logotipo (`BrandLogo`) está hecho con vistas, y la «G» del botón de Google es un PNG (`src/ui/brand/google-g.png`), así que no hizo falta `react-native-svg`.

## PowerSync

Agregado en la fase 5 (2026-12-18). El servicio de PowerSync corre aparte (en local, desde su código; ver `companion-api/docs`) y su licencia es FSL-1.1-ALv2, que permite este uso. Los paquetes del cliente que instala la app son Apache-2.0, y `op-sqlite` es MIT.

- **Web.** `@powersync/web` trabaja en workers que se sirven desde `public/@powersync/`. Esa carpeta la llena `npm run sync:assets` (corre solo antes de `npm run web` y `npm run web:test`) y no se sube al repositorio. Metro necesita la condición `react-native-web` para resolver la versión web del SDK (`metro.config.js`).
- **Android.** `op-sqlite` es un módulo nativo: hace falta una compilación de desarrollo (`expo run:android` o EAS), no Expo Go.
- **Pruebas.** Jest transforma `@powersync` porque se publica como módulos ES (`jest.config.js`), y `jest.setup.ts` sustituye la apertura de la base nativa. Las pruebas de `src/core/sync` usan una base de verdad en memoria con `node:sqlite`, que trae Node 22.13 o posterior (el CI usa Node 24): no hace falta otra dependencia.

## Lo que todavía no se instala

El inicio de sesión nativo con Google en Android (`@react-native-google-signin/google-signin`) llega en su fase. `@powersync/react` (ganchos de React del SDK) no se instala: la app solo necesita el estado de la conexión, y lo lee con `useSyncExternalStore`.

## Avisos de `npm audit`

Al 2026-12-13, `npm audit` reporta 22 avisos de severidad moderada, todos por `minimatch` como dependencia indirecta de Jest y de las herramientas de Expo (solo desarrollo y compilación; no va en la app). La corrección que propone npm (`npm audit fix --force`) baja `jest-expo` a una versión incompatible con el SDK, así que no se aplica: se resuelve al actualizar Expo.
