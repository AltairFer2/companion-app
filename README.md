# companion-app

## Sincronización al recibir cada prompt

**Google Drive:** por instrucción del propietario del 13-dic-2026, no subir, actualizar ni sincronizar archivos en Drive sin su permiso explícito para la operación concreta. Esta condición incluye el README y prevalece sobre cualquier sincronización automática indicada anteriormente. La descarga de cambios desde Git no autoriza publicaciones en Drive.

Por instrucción del propietario del 13-dic-2026, antes de atender cada nuevo prompt se debe comprobar la rama, el remoto y el estado de Git, y descargar los cambios del remoto configurado con `git fetch`. Si hay cambios remotos pendientes, integrarlos con `git pull --ff-only` únicamente cuando el árbol de trabajo esté limpio y la rama permita avance directo. Si hay cambios locales, divergencia, conflictos o falta de acceso, conservar el trabajo, informar del impedimento y no forzar la integración. Después, releer el README vigente. Esta regla no autoriza commits, push, stash automático, cambios de rama, despliegues ni reinicios de servicios.

Aplicación de COMPANION Mitsu: sistema de inventarios y punto de venta multi-tenant que opera sin internet. Expo, React Native y RN Web en TypeScript estricto para Android y web en la raíz, y el escritorio de Windows con Tauri 2 y Rust en `desktop/`.

Este README es el **tablero del repositorio**: fases, subfases y su estado. El objetivo es la **aplicación completa y funcional**, no un esqueleto. Se construye por fases: primero los cimientos y un módulo de referencia, después el punto de venta y todos los demás módulos.

## Cómo levantarlo

Requisitos: Node 24 y npm 11. Para Android, además, un emulador o un teléfono con depuración USB.

```bash
npm install                       # instala las dependencias y activa el hook de husky
cp .env.dev.example .env.dev      # en PowerShell: Copy-Item .env.dev.example .env.dev
npm run web                       # abre la app en el navegador
```

Al abrir se ve el **inicio de sesión con Google**. Con sesión, la app muestra el menú y las pantallas que permite el rol. La muestra del sistema de diseño sigue en la ruta `/showcase`.

Para iniciar sesión hacen falta companion-api corriendo en `dev` y las variables `EXPO_PUBLIC_FIREBASE_*` de `.env.dev`. En `dev` el inicio de sesión va contra el **emulador de Firebase Auth** (`npm run emulator`); para que la API acepte sus tokens se pone `COMPANION_FIREBASE_EMULADOR=127.0.0.1:9099` en el `.env.dev` de companion-api. El emulador entrega tokens sin firma: solo se acepta en `dev`, y tanto la app como la API se niegan a arrancar con él en `test`. Sus tokens salen a nombre del proyecto con el que arranca (`demo-companion`), así que con el emulador ese es el valor de `EXPO_PUBLIC_FIREBASE_PROJECT_ID` aquí y de `COMPANION_FIREBASE_PROYECTO` en la API.

En Android, con cuentas reales, «Continuar con Google» abre el **selector de cuentas de Google del sistema** y necesita `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, el cliente web de OAuth del proyecto (el `client_id` de tipo 3 de `google-services.json`). Contra el emulador no hay selector: la cuenta con la que se entra se elige en `EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT` (una cuenta del emulador, como `prueba@example.com`); en web la elige la ventana del emulador. La configuración de Firebase (estas variables y las `EXPO_PUBLIC_FIREBASE_*`) se valida al iniciar sesión, no al abrir la app: si falta una variable, o si la cuenta de prueba se define sin el emulador, el mensaje que lo explica sale al tocar «Continuar con Google».

`google-services.json` identifica la app ante Google y Firebase y **no se sube** (`.gitignore` lo excluye). Al generar el proyecto nativo se indica dónde está la copia local: `GOOGLE_SERVICES_JSON=C:/ruta/google-services.json npx expo prebuild --platform android`. `expo prebuild` puede volver a crear `android/` desde cero: guarda antes `android/local.properties`, que no se regenera. En un teléfono, `adb reverse tcp:<puerto> tcp:<puerto>` con 8081 (Metro), 8010 (API), 9099 (emulador) y 8080 (PowerSync) deja usar `localhost` y `127.0.0.1` sin cambiar `.env.dev`.

En el navegador **la sesión viaja en una cookie `HttpOnly`** que pone la API: la app no guarda ningún token en `localStorage` ni en `sessionStorage`. Para que el navegador mande esa cookie, la app y la API deben compartir dominio (en `dev`, `localhost:8081` y `localhost:8000`) y el origen de la app debe estar en `COMPANION_ORIGENES_PERMITIDOS` de la API. El detalle está en el ADR 0003 de companion-api.

| Comando | Qué hace |
|---------|----------|
| `npm run web` | Servidor de desarrollo y la app en el navegador, con `.env.dev` |
| `npm run android` | Lo mismo en un emulador o teléfono Android. Necesita la compilación de desarrollo instalada en el dispositivo (subfase 2.1) |
| `npm start` | Solo el servidor de desarrollo |
| `npm run web:test`, `npm run android:test`, `npm run start:test` | Lo mismo contra el entorno `test`, con `.env.test` (se copia de `.env.test.example`) |
| `npm run lint` | ESLint sin advertencias y comprobación de formato con Prettier |
| `npm run typecheck` | Verificación de tipos (`tsc --noEmit`) |
| `npm test` | Pruebas con Jest |
| `npm run format` | Aplica el formato de Prettier |
| `npm run api:types` | Regenera `src/core/api/schema.ts` desde `../companion-api/docs/openapi.yaml`. Se corre cada vez que cambia el contrato |
| `npm run emulator` | Levanta el emulador de Firebase Auth en `127.0.0.1:9099` (necesita Java) |
| `npx expo export --platform web` | Genera la web estática en `dist/` |

- El gestor de paquetes es **npm**. Las versiones están fijadas y cada dependencia se justifica en [docs/dependencias.md](docs/dependencias.md).
- Si falta `.env.dev` o alguna variable, la app falla al abrir con un mensaje que dice qué variable falta.
- Con un emulador de Android, `localhost` es el propio emulador: para llegar a la API de la computadora se usa `http://10.0.2.2:8000` en `EXPO_PUBLIC_API_URL`.

## Herramientas locales preparadas (2026-12-13)

- Node 26.13.1 LTS y npm 11.20.0 existentes, comprobados; generador oficial `create-expo-app` 5.1.10 descargado y verificado en la caché de npm.
- OpenJDK 17.0.21.1 portátil preparado para Android, sin sustituir el Java de Android Studio. SDK Android existente: Platform 37.0, Build Tools 36.0.0 y ADB 37.0.1.
- Para cargar las herramientas en esta consola: `. .\scripts\activar_entorno.ps1`. No cambia las variables globales del usuario.
- Compilación nativa de Android en esta PC (2026-12-18): con el CMake 3.22.1 que instala el SDK, su ninja 1.10.2 no admite rutas de más de 260 caracteres y la compilación falló en `react-native-worklets` (ruta de 270). Lo resolvió **CMake 3.31.6**, que trae ninja 1.12.1, descargado del repositorio del SDK de Android y comprobado por su SHA-1. Está en `%LOCALAPPDATA%\COMPANION\cmake-3.31.6` y se indica con `cmake.dir` en `android/local.properties`, que no se sube.
- Firma de depuración propia de Companion (2026-12-20): `%LOCALAPPDATA%\COMPANION\firmas\companion-debug.keystore`, alias `companion-debug`, con su contraseña en `companion-debug.properties` en la misma carpeta, fuera de Git. Huella SHA-1 `46:A5:2B:53:FF:07:13:0B:C7:A8:A4:B7:E1:B8:56:61:BB:CC:A6:23`, registrada en Firebase para `com.mitsu.companion`. Se usa sin tocar `android/` con las propiedades de Gradle `android.injected.signing.store.file`, `.store.password`, `.key.alias` y `.key.password` en `gradlew assembleDebug`, con `ANDROID_HOME` apuntando al SDK. Sin ella Gradle firma con la llave de la plantilla de React Native, cuya huella no está registrada y con la que Google rechaza el selector. Si se pierde, hay que crear otra y registrar su huella.
- La base de desarrollo de la API usa temporalmente PostgreSQL 19.0 portátil en Windows, sin Docker, por decisión expresa del propietario. La app no recibe sus credenciales.
- **La aplicación todavía no arranca:** sigue pendiente 1.3, no existen `package.json` ni proyecto Expo. No se creó una plantilla ni se adelantaron las pantallas. Rust y C++ para el escritorio Tauri siguen pendientes de su fase.

## Para cualquier IA que trabaje aquí: leer primero

1. Lee este archivo completo y [CLAUDE.md](CLAUDE.md) antes de tocar nada. Este tablero es la fuente de verdad sobre qué sigue en este repositorio.
2. Trabaja en la **primera subfase sin marcar** de la primera fase no completada. No adelantes fases.
3. Una fase solo empieza cuando su dependencia en companion-api está completada.
4. Al empezar una fase ponla en 🟡 En curso. Al terminar una subfase, marca su casilla.
5. Una fase pasa a ✅ Completada solo si se cumplió su criterio de cierre y **ejecutaste** lint, tipos y pruebas. Reporta el resultado real aunque algo falle.
6. Si algo te bloquea, pon la fase en ⛔ Bloqueada y anota el motivo en [Preguntas abiertas](#preguntas-abiertas).
7. Si algo es ambiguo, pregunta. No inventes la API de PowerSync ni la de companion-api: léelas de la documentación oficial y del contrato OpenAPI.
8. No cambies el alcance por iniciativa propia. Lo que detectes fuera de alcance va como recomendación aparte.
9. Al cerrar tu sesión, agrega una línea a la [Bitácora](#bitácora).

Estados: ⬜ Pendiente · 🟡 En curso · ✅ Completada · ⛔ Bloqueada

## Reglas de commits y autoría (obligatorias)

- **Ningún commit puede tener como autor ni como coautor a una IA.** El autor es siempre el nombre y correo que el propietario ya tiene configurados en Git.
- Prohibido en commits, pull requests y archivos: `Co-authored-by` de cualquier IA (Claude, Codex, Copilot u otra), `Generated-by`, "Created with AI", "Generated with ...", nombres de bots o agentes y cualquier firma automática. Si tu herramienta la agrega por defecto, quítala antes de confirmar.
- Nunca modifiques `user.name`, `user.email`, claves SSH, firmas GPG, credenciales ni tokens.
- No hagas commit, push, merge, rebase, tags ni pull requests sin instrucción explícita del propietario.
- Antes de cada commit muestra: archivos modificados, resumen, pruebas ejecutadas, resultado de lint y compilación, rama actual y mensaje propuesto.
- **Formato del mensaje: `TIPO: descripción en español`.** Es el mismo que el propietario usa en sus otros proyectos. No se usa Conventional Commits.

  | Tipo | Cuándo |
  |------|--------|
  | `ADD:` | Algo nuevo: una pantalla, un componente, un archivo |
  | `MOD:` | Un cambio en algo que ya existía |
  | `FIX:` | La corrección de un error |
  | `UPD:` | Una actualización de contenido o de avance: el tablero de fases, textos, recursos |
  | `DOC:` | Documentación |

  La descripción dice qué cambió en lenguaje llano, empieza en minúscula y no lleva punto final. Si hace falta más detalle, va en el cuerpo del commit. Ejemplo: `ADD: aviso de conexión perdida que el usuario confirma`.
- Commits pequeños y atómicos: un solo cambio lógico cada uno.
- Nunca `push --force` sin autorización explícita.
- Después de cada commit verifica la autoría: `git log -1 --format="%an <%ae>%n%b"`. No debe aparecer ninguna IA.
- **Este repositorio es público y no tiene licencia:** todos los derechos reservados. Jamás se suben secretos, credenciales, archivos `.env` reales, `google-services.json` ni datos reales de clientes.

## Estado

| Fase | Nombre | Depende de | Estado |
|------|--------|------------|--------|
| 1 | Repositorio y cimientos | — | 🟡 En curso |
| 2 | Sistema de diseño con Tailwind | 1 | ✅ Completada |
| 3 | Núcleo, login y navegación | 2 y companion-api Fase 6 | ✅ Completada |
| 4 | Pantallas genéricas y `catalog` | 3 | ✅ Completada |
| 5 | Operación sin conexión | 4 y companion-api Fase 8 | 🟡 En curso |
| 6 | Punto de venta y clientes | 5 y companion-api Fase 7 | ⬜ Pendiente |
| 7 | Tickets y cuenta de WhatsApp | 6 y companion-api Fase 9 | ⬜ Pendiente |
| 8 | Escritorio con Tauri 2 | 6 | ⬜ Pendiente |
| 9 | Administración del negocio | 4 y companion-api Fase 5 | ⬜ Pendiente |
| 10 | Catálogo completo | 4 y companion-api Fase 10 | ⬜ Pendiente |
| 11 | Inventario | 10 y companion-api Fase 11 | ⬜ Pendiente |
| 12 | Caja, devoluciones, descuentos y lealtad | 6 y companion-api Fase 12 | ⬜ Pendiente |
| 13 | Cotizaciones y pedidos | 12 y companion-api Fase 13 | ⬜ Pendiente |
| 14 | Compras | 11 y companion-api Fase 14 | ⬜ Pendiente |
| 15 | Empleados, comisiones y finanzas | 12 y companion-api Fase 15 | ⬜ Pendiente |
| 16 | Suscripción y consumo | 9 y companion-api Fase 16 | ⬜ Pendiente |
| 17 | Reportes y bitácora | 15 y companion-api Fase 17 | ⬜ Pendiente |
| 18 | Cierre y verificación | 1 a 17 | ⬜ Pendiente |

## Decisiones fijas de este repositorio

- Expo con Expo Router, TypeScript estricto, react-native-web, TanStack Query, react-hook-form con zod, el SDK de PowerSync para React Native y el cliente tipado generado desde el OpenAPI de companion-api.
- **Estilos con Tailwind CSS** (decisión del propietario del 2026-12-13). En React Native y RN Web se usa a través de NativeWind, que aplica las mismas clases en Android y en web. Versiones: NativeWind 4.2.7 con Tailwind CSS 3.4.19, sobre Expo SDK 58; el porqué y las comprobaciones están en [docs/dependencias.md](docs/dependencias.md).
- **Plataformas:** Android, web y Windows (Tauri). iOS queda fuera por ahora.
- **Nombre de paquete de Android:** `com.mitsu.companion`, uno solo para todos los entornos. El entorno lo deciden las variables `EXPO_PUBLIC_*`, no el paquete.
- **Los módulos configuran, no dibujan.** Una lista de productos es `ResourceListScreen` con una configuración de columnas, no una pantalla nueva. Ningún módulo define su propio botón, input, tabla o modal: todo sale de `src/ui`.
- Un solo sistema de diseño con dos temas, **oscuro (el de fábrica, negro con morado neón) y claro**: los colores de ambos se definen una vez, en `src/ui/theme/palette.json`, y Tailwind los toma de ahí. El tema elegido se guarda en el perfil de la persona y la sigue a cualquier equipo. **Las clases de Tailwind se escriben solo dentro de `src/ui`.** Los módulos no llevan clases ni valores sueltos.
- **Sesión en el navegador por cookie `HttpOnly`** (decisión del propietario del 2026-12-14): ningún token se guarda en `localStorage`. En Android el token de renovación va en el almacén seguro del sistema (`expo-secure-store`), y con él el resumen de la sesión sin el correo, para abrir sin conexión (5.6). Lo único que la web recuerda en `localStorage` es la preferencia de tema (`companion_theme`), que no es un dato de sesión.
- **Las imágenes se suben a la API** (`POST /files/`) y los recursos guardan su ruta. La app solo muestra imágenes que entrega la API (`src/core/media`), nunca direcciones de otro sitio.
- Los mismos componentes sirven para teléfono y escritorio, con dos puntos de quiebre: compacto y expandido. La única pantalla grande a medida es la del punto de venta, y se arma solo con componentes de `src/ui`.
- El menú se genera de las configuraciones de módulo y se filtra por permisos. Un botón sin permiso no se muestra.
- **La app muestra solo lo activo.** Nada se borra: "eliminar" en la interfaz inactiva el registro.
- Las claves de permisos vienen de la API en español, por ejemplo `catalogo.producto.inactivar`.
- Textos en español en un solo archivo de i18n, listo para agregar otros idiomas.
- Las lecturas salen de SQLite local vía PowerSync y las escrituras entran a su cola. Las pantallas nunca asumen que hay internet.
- **Los datos sensibles no viven en el dispositivo.** Los teléfonos y correos de personas están cifrados en el servidor y no bajan con la sincronización: la app los pide a la API, con conexión y con permiso.
- Las tablas locales conservan los nombres en español de la base de companion-api (`ope_producto`, `id_producto_pk`). El resto del código va en inglés.
- Cada hora se muestra en la zona horaria de la sucursal. Los servidores trabajan en UTC-6.
- Nadie escribe a mano un tipo que ya exista en el contrato OpenAPI.
- El escritorio no duplica lógica de negocio ni interfaz: `desktop/` solo aporta lo que la web no puede hacer.
- La interfaz debe poder ofrecer una experiencia simple (al estilo de Treinta) y otra de mostrador (al estilo de Aronium) sobre los mismos datos y permisos. Es una guía de diseño: no se construyen dos aplicaciones.
- README, documentación y comentarios en español.

Estructura objetivo:

```
companion-app/
├── app/                     # rutas de Expo Router: archivos delgados que solo reexportan pantallas
├── src/
│   ├── ui/                  # sistema de diseño único, con Tailwind: Button, TextField, Select, DataTable, Modal...
│   ├── resources/           # ResourceListScreen, ResourceFormScreen, ResourceDetailScreen
│   ├── core/                # api, auth, permissions (useCan, <Can>), media, settings (perfil, tema, negocio), sync (PowerSync), i18n
│   └── modules/<modulo>/    # configuración del recurso: campos, columnas, filtros, permisos
├── desktop/
│   ├── src-tauri/
│   │   ├── src/             # lib.rs, printing.rs, cash_drawer.rs, backup.rs, auth_callback.rs
│   │   └── tauri.conf.json  # la build web de la raíz es su frontend
│   └── scripts/             # compila la web y la copia al shell
├── tailwind.config.js       # el tema: colores, espaciados y tipografías
└── package.json
```

## Entornos

| Recurso | dev | test |
|---------|-----|------|
| API | companion-api en `dev`, local | companion-api en `test`, cuando exista su base en la nube |
| Firebase Auth | Emulador local | El proyecto de Firebase que el propietario ya usa en otro de sus proyectos (companero-rol) |
| SQLite local | `companion_dev.db` | `companion_test.db` |

- El entorno y la URL de la API se toman de variables `EXPO_PUBLIC_*`: `EXPO_PUBLIC_COMPANION_ENV` (`dev` o `test`) y `EXPO_PUBLIC_API_URL`. `src/core/config` las valida y falla con un mensaje claro si falta alguna o no es válida.
- El paquete de Android es el mismo en los dos entornos, `com.mitsu.companion`: en un mismo equipo Android hay una sola instalación, que apunta al entorno con el que se compiló.
- En escritorio, cada entorno usa un identificador de aplicación y un archivo SQLite distintos, para tener ambos instalados sin mezclar datos.

## Fases y subfases

### Fase 1: Repositorio y cimientos

**Estado:** 🟡 En curso

**Objetivo:** que el repositorio exista en GitHub con sus reglas, herramientas de calidad y CI.

- [x] **1.1 Repositorio local.** `git init` con la rama `main` y primer commit con el propietario como único autor (2026-12-13).
- [x] **1.2 Publicarlo en GitHub.** Repositorio **público**, sin licencia (2026-12-13).
- [x] **1.3 Proyecto Expo.** Expo con Expo Router, TypeScript estricto y react-native-web, con versiones fijadas y el gestor de paquetes aprobado en el plan técnico de companion-api. Hecho con Expo SDK 58 y npm; las versiones y su porqué están en [docs/dependencias.md](docs/dependencias.md) (2026-12-13).
- [x] **1.4 Archivos base.** `CLAUDE.md` con las reglas de código y de commits, `.gitignore`, `.editorconfig`, `.env.dev.example` y `.env.test.example` sin secretos reales, y la sección [Cómo levantarlo](#cómo-levantarlo) de este README (2026-12-13).
- [x] **1.5 Calidad.** ESLint, Prettier, verificación de tipos y una prueba de humo (`tests/app.test.tsx` abre la ruta inicial con Expo Router) (2026-12-13).
- [x] **1.6 Hooks con husky.** Lint y tipos antes de cada commit, en `.husky/pre-commit`. El hook se activa en cada copia del repositorio al correr `npm install` (2026-12-13).
- [x] **1.7 CI.** Workflow de GitHub Actions que corre lint, tipos y pruebas, en `.github/workflows/ci.yml`. Los tres comandos pasan en local; **el workflow todavía no ha corrido en GitHub**, corre por primera vez cuando el propietario suba estos cambios (2026-12-13).
- [ ] **1.8 Proteger la rama `main`.**

**Criterio de cierre:** el repositorio existe en GitHub, todos sus commits tienen como único autor al propietario y el CI corre en verde.

### Fase 2: Sistema de diseño con Tailwind

**Estado:** ✅ Completada

**Objetivo:** un solo sistema de componentes y un solo tema, del que saldrá toda la interfaz.

- [x] **2.1 Tailwind.** Instalar y configurar Tailwind con NativeWind, con la versión del plan técnico. Comprobar que la misma clase se ve igual en Android y en web. NativeWind 4.2.7 con Tailwind CSS 3.4.19. Comprobado el 2026-12-18 en un teléfono HONOR JDY-LX3 (Android 16, arm64-v8a) con la compilación de depuración, frente a Chrome: en la pantalla de inicio de sesión, el botón «Continuar con Google» mide 56 dp de alto con 42 dp de margen en los dos, y el fondo del botón, el de la tarjeta y el morado de la marca tienen el mismo color exacto. Diferencias por diseño: Android usa la fuente del sistema (`sans-serif`) y el halo del fondo es solo de web (`web:bg-neon-haze`). Se encontró y corrigió que, en compacto, el cambio de tema quedaba debajo de la barra de estado; ahora respeta el margen seguro en Android (48 dp = 32 de la barra + 16) y en web sigue a 16 dp del borde.
- [x] **2.2 Tema.** Colores, espaciados y tipografías definidos una sola vez, con el contraste comprobado por pruebas (2026-12-13). Desde la subfase 2.10 son dos temas y los colores viven en `src/ui/theme/palette.json`.
- [x] **2.3 Diseño adaptable.** Dos puntos de quiebre, compacto y expandido (desde 768 px), con el prefijo `expanded:` y el hook `useBreakpoint()` (2026-12-13).
- [x] **2.4 Componentes de `src/ui`.** `Button`, `TextField`, `Select`, `DataTable`, `Modal`, el diálogo genérico de confirmación y los demás que pidan las pantallas genéricas. Todos se exportan desde `src/ui/index.ts` y se ven en la muestra que abre la app (2026-12-13).
- [x] **2.5 Textos.** `src/core/i18n` con todos los textos en español en un solo archivo, `es.ts`, y la función tipada `t('clave')` (2026-12-13).
- [x] **2.6 Reglas de importaciones y de estilos.** Reglas de ESLint que impiden que `src/modules` importe primitivas de `react-native` o escriba clases de Tailwind. Están en `eslint.config.js` y las comprueba `tests/lint-rules.test.ts` (2026-12-13).
- [x] **2.7 Variables de entorno.** Entorno y URL de la API por `EXPO_PUBLIC_*`, validados en `src/core/config` (2026-12-13).
- [x] **2.8 Rutas delgadas.** `app/` solo reexporta pantallas; una regla de ESLint lo exige (2026-12-13).
- [x] **2.9 Pruebas** de cada componente de `src/ui` (2026-12-13).
- [x] **2.10 Rediseño: tema oscuro y claro, neón y animaciones.** *(Comprobado en web y, el 2026-12-20, en Android en el HONOR, en los dos temas.)* Tema oscuro de fábrica en negro con morado neón y tema claro, elegibles con `ThemeToggle`; marco, divisor y texto de neón con un destello que recorre el tubo; entradas animadas; logotipo propio; inicio de sesión rediseñado (`AuthLayout`, `GoogleButton`); marco de la app con logotipo del negocio y foto o icono de la persona; `Avatar`, `Cover`, `Thumbnail`, `ImageField`, `IconPicker`, `SegmentedControl`, `Tabs` y `ActionCard`. Las animaciones se apagan con «reducir movimiento» (2026-12-14). Evidencia en Android (2026-12-20, HONOR JDY-LX3, 360 dp de ancho, `dev` con el emulador): el acceso y la app se ven bien en oscuro y en claro, y el tema cambia desde `ThemeToggle` y desde «Apariencia» en «Mi perfil»; el destello recorre el marco del acceso y el divisor del menú en los dos temas, y el texto y los marcos de neón de la muestra (`/showcase`); Inicio entra con aparición escalonada de unos 0,4 s y luego queda quieto; logotipo, `GoogleButton` (normal y cargando), `Avatar`, `Cover`, `Thumbnail`, `ImageField`, `IconPicker`, `SegmentedControl`, `Tabs` y `ActionCard` se ven bien, y `Tabs` y `SegmentedControl` responden al toque. Con «Quitar animaciones» del sistema (las tres escalas de animación en 0; Reanimated lee `transition_animation_scale`) el neón del acceso y el del menú quedan quietos y sin destello, e Inicio aparece completo en un solo cuadro. Se encontró y corrigió que, en «Mi perfil», el subtítulo de `Cover` se cortaba en el borde derecho de la portada: el texto ahora ocupa el ancho libre (`Stack` con `grow`, como en Inicio) y salta de línea. Con un nombre de negocio de 46 caracteres se lee completo en tres líneas en el HONOR y en web a 360 px, y en una línea en web a 1280 px, en los dos temas.

**Criterio de cierre:** la app abre en web y en Android mostrando los componentes base; lint, tipos y pruebas en verde; la regla de ESLint falla ante una importación prohibida de prueba.

### Fase 3: Núcleo, login y navegación

**Estado:** ✅ Completada

**Objetivo:** iniciar sesión con Google y navegar según los permisos que entrega Mitsu.

- [x] **3.1 Tipos del contrato.** Generados desde el OpenAPI de companion-api con openapi-typescript, con un comando documentado.
- [x] **3.2 Cliente de la API.** `src/core/api`, tipado y con TanStack Query.
- [x] **3.3 Login con Google.** *(Comprobada el 2026-12-20. En web corre de punta a punta contra el emulador de Firebase y la API real de `dev` —entrada, registro del negocio, recarga y salida—, comprobado en un navegador el 2026-12-14. En Android, comprobado el 2026-12-18 en un HONOR JDY-LX3 con la compilación de desarrollo, contra el emulador y la API de `dev`: «Continuar con Google» entra con la cuenta de prueba por `signInWithCredential` y `POST /auth/exchange/` (200), el menú coincide con los permisos del rol (con el Propietario muestra las 11 entradas; con una cuenta de prueba de rol Almacenista, invitada por el Propietario, muestra Inicio, Productos, Lista de precios, Categorías, Marcas y Mi perfil, y oculta Clientes, Clientes con crédito, Créditos, Formas de pago y Mi negocio, comprobado el 2026-12-20), al reabrir la app la sesión vuelve con `POST /auth/refresh/` desde el almacén seguro, y al salir la API cierra la sesión (`/auth/logout/`, 204) y la app ya no la restaura. El selector nativo de cuentas de Google quedó implementado el 2026-12-20 con `@react-native-google-signin/google-signin`: abre el selector del sistema, cambia el token de la cuenta elegida por el de Firebase con el mismo `signInWithCredential` y entrega el resultado a `SessionStore`, igual que el emulador. Está probado con simulacros y se comprobó en el HONOR el mismo 2026-12-20, con el APK de desarrollo firmado con la llave propia y la app y la API de `dev` apuntando temporalmente al proyecto real de Firebase, sin emulador: «Continuar con Google» abrió el selector de cuentas del sistema, se eligió una cuenta real de prueba y `POST /auth/exchange/` respondió 409 `registro_requerido` («Registra tu negocio») después de validar la identidad, porque esa cuenta no pertenece a ningún negocio. El formulario se cerró sin enviarlo («Usar otra cuenta») y la configuración de `dev` volvió al emulador. Ese mismo día se completó con una cuenta real de Google invitada en `dev` con el rol Almacenista a «Negocio de prueba dos» (invitación local, sin envío de correos): con la app y la API apuntando temporalmente al proyecto real, sin emulador, la cuenta se eligió en el selector del HONOR, `POST /auth/exchange/` respondió 200 y aceptó la invitación, y la app abrió «Negocio de prueba dos» con el rol Almacenista al pie del menú y las entradas que da ese rol (Inicio, Productos, Lista de precios, Categorías, Marcas y Mi perfil). La sesión se cerró (`/auth/logout/`, 204) y `dev` volvió al emulador.)* `src/core/auth`: inicio de sesión contra el emulador de Firebase, intercambio en `/auth/exchange` y manejo del token de Mitsu, según el ADR de login por plataforma de companion-api. En Android requiere una build de desarrollo: no funciona en Expo Go.
- [x] **3.4 Permisos.** `useCan` y `<Can>` en `src/core/permissions`.
- [x] **3.5 Navegación protegida y menú.** El menú se genera de las configuraciones de módulo y se filtra con `useCan`.
- [x] **3.6 Huella de la app de Android.** Obtener la huella SHA-1 de la build y entregársela al propietario para que la agregue en Firebase (pregunta 1). *(Registrada para la compilación de depuración: el propietario agregó en Firebase la huella `46:A5:2B:53:FF:07:13:0B:C7:A8:A4:B7:E1:B8:56:61:BB:CC:A6:23` de la firma de depuración propia de Companion (ver «Herramientas locales»), y el `google-services.json` que entregó el 2026-12-20 la trae como cliente de Android de `com.mitsu.companion`. Reemplaza a la de la llave de la plantilla de React Native (`5E:8F:16:…:F6:25`), que no se registró. La compilación de publicación saldrá de su propia llave, que aún no existe, y su huella se registrará cuando exista.)*
- [x] **3.7 Pruebas** de autenticación y permisos.
- [x] **3.8 Sesión por cookie en el navegador.** La web pide a la API que entregue el token de renovación en una cookie `HttpOnly` (`X-Session-Transport: cookie`) y no guarda ningún token; Firebase tampoco deja su sesión en el navegador. En Android el token sigue en el almacén seguro (2026-12-14).
- [x] **3.9 Perfil y tema de la persona.** `/settings/profile`: foto o icono de perfil, portada, nombre y tema oscuro o claro, guardados en su cuenta (`PATCH /auth/me/`). El tema de la cuenta manda al iniciar sesión en cualquier equipo (2026-12-14).

**Criterio de cierre:** login con Google contra el emulador y menú filtrado por permisos, contra companion-api en `dev`. *(Cumplido contra el emulador en web, el 2026-12-14, y en Android, el 2026-12-18. La huella de depuración está registrada en Firebase (3.6, cerrada el 2026-12-20) y el 2026-12-20 el selector nativo abrió en el HONOR una sesión de Companion con una cuenta real vinculada a un negocio de prueba (3.3). Todas las subfases de la fase están comprobadas.)*

### Fase 4: Pantallas genéricas y `catalog`

**Estado:** ✅ Completada

**Objetivo:** administrar productos solo con piezas genéricas. Es la plantilla que copiarán los demás módulos.

- [x] **4.1 `ResourceListScreen`.** Lista con columnas, filtros, búsqueda y acciones por permiso, a partir de una configuración. Muestra solo lo activo.
- [x] **4.2 `ResourceFormScreen`.** Formulario a partir de una configuración de campos, con react-hook-form y zod.
- [x] **4.3 `ResourceDetailScreen`.**
- [x] **4.4 Módulo `catalog`.** `src/modules/catalog` solo con configuración de campos, columnas, filtros y permisos. Categorías, impuestos, productos y variantes, sin componentes propios.
- [x] **4.5 Pruebas** de las pantallas genéricas y de permisos.
- [x] **4.6 Campo de imagen y alta rápida.** Las pantallas genéricas aceptan campos `image` (suben a `POST /files/` y guardan la ruta), columnas con miniatura y `quickCreate` en un campo de selección: desde el formulario del producto se crea una categoría sin salir de él (2026-12-14).

**Criterio de cierre:** lista y formulario de productos funcionando contra la API en `dev`, hechos solo con `src/ui` y `src/resources`. *(Cumplido el 2026-12-20: la lista se vio con los datos de `dev` en Android y en web; el formulario dio de alta un producto en web y lo editó en Android contra la API en `dev`, sin duplicarlo.)*

### Fase 5: Operación sin conexión

**Estado:** 🟡 En curso. Sigue abierta: el criterio de cierre se cumple en web (2026-12-18) y en Android (2026-12-20), y los permisos sin conexión en Android (5.6) quedaron comprobados en el HONOR el 2026-12-20; falta el cifrado local (5.7).

**Objetivo:** que la app lea de SQLite local, encole sus escrituras y nunca asuma que hay internet.

- [x] **5.1 Leer la documentación oficial de PowerSync.** SDK para React Native y su soporte para web. No se inventa su contrato. *(Hecho: docs.powersync.com, los README de los paquetes y sus tipos. Versiones y licencias en [docs/dependencias.md](docs/dependencias.md#powersync).)*
- [x] **5.2 Integración de PowerSync.** `src/core/sync` con el esquema local, SQLite por entorno (`companion_dev.db` y `companion_test.db`) y un conector que obtiene el token en `/sync/token` y sube la cola a `/sync/upload`. *(Hecho: cada recurso declara en `local` qué columna guarda cada campo y con eso se arma el esquema; `SyncProvider` abre la base de la sesión, se conecta con la dirección que trae el token y reintenta si abrió sin conexión; la cola se agrupa por registro y sube con los mismos campos del formulario, la versión que se conocía y una llave por cambio. Cada persona en cada negocio tiene su propia base (`companion_dev_<negocio>_<persona>.db`): otra cuenta nunca la abre ni sube su cola. Al cambiar de negocio la base anterior se cierra y conserva su cola: desde ese instante no se muestra ni pide token ni sube nada con la sesión del otro negocio, y su cola sube al volver. El caché de datos en memoria también es uno por persona y negocio: al cambiar, la pantalla empieza vacía y nunca muestra lo del negocio anterior. Al cerrar sesión se borra, con lo que no se haya subido. En Android corre con la compilación de desarrollo (`op-sqlite`), comprobado en el HONOR el 2026-12-20 con la 5.8.)*
- [x] **5.3 Datos locales en `catalog`.** Las lecturas salen de SQLite local y las escrituras entran a la cola. *(Hecho: categorías, marcas y productos con sus presentaciones. Los impuestos del producto siguen por la API: sin conexión un alta mandaría la lista vacía. Sin conexión el buscador compara solo el nombre; con la API también la marca y el SKU.)*
- [x] **5.4 Aviso de conexión perdida.** `core/sync` detecta la pérdida de conexión y la app muestra, con el diálogo genérico de `src/ui`, un aviso que el usuario confirma: no tiene conexión, puede seguir trabajando y sus cambios se sincronizarán al reconectar. *(Hecho: una vez por cada corte, solo si antes hubo conexión.)*
- [x] **5.5 Aviso de cambio descartado.** Cuando el servidor descarta un cambio por conflicto de versión. *(Hecho: un aviso para el conflicto y otro con el motivo para cualquier otro rechazo.)*
- [x] **5.6 Permisos sin conexión.** El resumen de permisos se guarda cifrado en el dispositivo, sin ventana de gracia ni fecha de vencimiento. *(Hecho en Android y comprobado en el HONOR el 2026-12-20. Al abrir la sesión, `SessionStore` guarda en el almacén seguro (`expo-secure-store`) el token de renovación y el resumen de su sesión como una sola unidad: una sola llave por entorno y una sola escritura, con el resumen sin el correo y atado a la sesión, la persona y el negocio; si algo no coincide, no se usa. Las lecturas, escrituras y borrados del almacén van en fila, en el orden en que se pidieron. Cada sesión tiene un turno que cambia al abrir otra o al cerrarla: una renovación o una apertura que contesta tarde se descarta, así que nunca reabre una sesión cerrada ni queda el token de una cuenta con el resumen de otra. Al cerrar sesión, antes de borrar se marca la sesión como cerrada; si el borrado falla y la marca pudo guardarse, la marca impide volver a abrirla, con o sin red, hasta que se borre o se guarde otra. Si tampoco la marca pudo guardarse, la app queda sin sesión y avisa, pero esa protección no queda garantizada. Las instalaciones anteriores, que solo tienen el token, siguen renovando en línea y pasan al formato nuevo cuando la API renueva la sesión; sin red no abren, porque no tienen resumen. Al abrir en frío se renueva la sesión con la API, y el resumen guardado se usa solo si falla la comunicación (`NetworkError`); cualquier otro error deja la sesión cerrada. Los fallos de SecureStore llegan como `StorageError`, aparte de los de la red: si el almacén no puede leer o guardar la sesión, la app no la abre, ni siquiera sin conexión, y avisa. Si la API rechaza la sesión, se cierra con su aviso y se borra lo guardado. Al volver la red, `SyncProvider` renueva primero la sesión, aplica los permisos vigentes de la API y después pide el token de PowerSync y sube la cola. La web no cambia: no guarda nada de la sesión y al recargar sin conexión no la abre. En el HONOR, como Almacenista: con el token del formato anterior, la app renovó en línea y pasó al formato nuevo; luego, sin acceso a la API ni a PowerSync, reabrió en frío en Inicio con su menú (Productos, Lista de precios, Categorías, Marcas y Mi perfil), la lista con sus 17 productos y el detalle, sin «Nuevo producto», «Importar», «Editar» ni «Inactivar», y la API no recibió ninguna petición; al reconectar llegaron `/auth/refresh/` y luego `/sync/token/`. El token y el resumen quedan protegidos por el almacén de llaves de Android; el SQLite sigue sin cifrar hasta la 5.7.)*
- [ ] **5.7 Cifrado local en Android.** Evaluar cómo cifrar el SQLite y documentarlo en el ADR de cifrado local de companion-api. *(En curso. ADR 0005 de companion-api, propuesto. SQLCipher en Android con la llave en el almacén seguro; para la web, la opción A (la llave llega de la API con la sesión y solo vive en memoria) queda como propuesta, con su alcance escrito en el ADR. El 2026-12-20 se comprobó que la app compila con SQLCipher (op-sqlite 18.2.5 trae SQLCipher 4.19.0 y OpenSSL 3.3.2), en una copia aparte y sin tocar la instalación del HONOR. Ese mismo día, con una app de prueba aislada (`com.mitsu.companion.prueba`) instalada en el HONOR junto a la app, sin tocarla, una base cifrada con su llave en SecureStore, con un registro ficticio y una operación en cola, reabrió en frío sin conexión y recuperó los dos; sin la llave, ni op-sqlite ni SQLite normal la leen. Después, con una compilación aislada de la app completa (`com.mitsu.companion.cifrada`, solo `dev`), la llave de `expo-crypto` en SecureStore y la base cifrada, se comprobaron la descarga inicial, una edición sin conexión que sobrevivió al reinicio con su operación en cola, y la subida al reconectar: la API actualizó una sola vez la misma presentación y la cola quedó vacía. El cifrado ya está en el código, apagado: solo se activa con `EXPO_PUBLIC_LOCAL_DB_ENCRYPTION=sqlcipher` en `dev`, en una compilación de prueba que traiga SQLCipher, y solo para bases nuevas (la llave sale de `expo-crypto` y vive en SecureStore). Con la compilación de prueba `com.mitsu.companion.cifrada2` se comprobaron en el HONOR el cierre de sesión (con la cola vacía borra la base y su llave; con cambios pendientes conserva las dos, avisa y los sube al volver) y la pérdida de la llave (conserva el archivo, muestra el estado y no sube nada). Solo una base que de verdad no existe recibe llave: si el archivo no abre, la app busca su nombre en la carpeta de bases con `readDirectoryAsync` de `expo-file-system/legacy`, y si está o la carpeta no se lista, la base queda bloqueada sin crear ni reemplazar la llave (comprobado en el HONOR con un `.db` sin permisos y con una carpeta que Android no pudo listar). La instalación principal sigue sin cifrar. Falta probar altas, inactivaciones, rechazos y conflictos, medir el rendimiento y probar el paso de la base actual a la cifrada, que el ADR propone sin perder la cola. Las tres decisiones de Android (qué ofrecer cuando falta la llave, cuándo activar el cifrado en la instalación principal y qué hacer con la base en claro con cambios sin subir al cerrar sesión) quedaron como propuestas en el ADR, esperando al propietario.)*
- [x] **5.8 Prueba de extremo a extremo.** Editar un producto sin conexión, reconectar y verlo en el servidor, sin duplicar operaciones. *(Comprobada en web y en Android. En el HONOR el 2026-12-20, con «PRUEBA FORMULARIO FASE 4»: se cortó solo el acceso del teléfono a la API y a PowerSync, salió el aviso «Sin conexión» y se confirmó; el precio pasó de 32.75 a 41.20 sin conexión, quedó en la cola local y la API siguió con 32.75; al reconectar hubo una sola subida, una sola llave nueva y la `version` de la presentación pasó de 2 a 3 una sola vez, en el mismo producto y sin duplicados. En Chrome el 2026-12-18: aviso confirmado, edición sin conexión, subida al reconectar con la misma llave en los dos intentos y `version` del servidor de 4 a 5 una sola vez. También dos negocios en el mismo navegador con una edición en cola: la otra cuenta no ve ni sube nada ajeno, y la edición sube cuando vuelve su dueño.)*
- [x] **5.9 Documentar qué funcionó** en Android y en web, en `companion-api/docs`. *(Hecho en `companion-api/docs/sincronizacion-en-dispositivos.md`: web el 2026-12-18 y Android el 2026-12-20. Lo que falta de Android, los permisos sin conexión (5.6) y SQLCipher (5.7), se agregará ahí.)*

**Criterio de cierre:** la prueba de extremo a extremo pasa y el aviso de conexión perdida aparece y se confirma.

### Fase 6: Punto de venta y clientes

**Estado:** ⬜ Pendiente

**Objetivo:** vender desde la app, con o sin conexión. Es la pantalla principal del producto.

- [ ] **6.1 Clientes.** Lista y formulario con las pantallas genéricas. El teléfono y el correo se piden a la API; sin conexión se muestra solo el nombre.
- [ ] **6.2 Formas de pago.** Configuración con las pantallas genéricas.
- [ ] **6.3 Pantalla de venta.** Búsqueda de productos por nombre, SKU o código, carrito con cantidades, cliente opcional y totales con impuestos. Armada solo con componentes de `src/ui`, en sus dos tamaños.
- [ ] **6.4 Lector de códigos de barras.** Con la cámara en Android y con lector de teclado en web y escritorio.
- [ ] **6.5 Cobro.** Una o varias formas de pago, cambio y folio con la serie del dispositivo.
- [ ] **6.6 Venta sin conexión.** Se guarda en local con su identificador definitivo y sube al reconectar, sin duplicarse.
- [ ] **6.7 Historial y cancelación.** Ventas recientes, detalle y cancelación con permiso.
- [ ] **6.8 Modo simple.** Registrar una venta en pocos toques, sobre los mismos datos.
- [ ] **6.9 Pruebas,** incluida la de una venta hecha sin conexión.

**Criterio de cierre:** una venta con dos productos y dos formas de pago se cobra sin conexión en Android y aparece una sola vez en el servidor al reconectar.

### Fase 7: Tickets y cuenta de WhatsApp

**Estado:** ⬜ Pendiente

**Objetivo:** que cada negocio configure desde la app la cuenta personal de WhatsApp con la que envía sus tickets, y que el cajero vea si el ticket salió.

- [ ] **7.1 Pantalla de configuración.** Vincular la cuenta, ver su estado (sin vincular, esperando código, vinculada, desconectada) y desvincularla, con los endpoints que publique la Fase 9 de companion-api. Preparada para más de una cuenta.
- [ ] **7.2 Plantilla del ticket.** Edición y vista previa.
- [ ] **7.3 Estado del envío en la venta.** Pendiente, enviado o fallido, y reenvío con permiso.
- [ ] **7.4 Permisos.** Cada pantalla aparece solo con su permiso de `mensajeria`.
- [ ] **7.5 Pruebas.**

**Criterio de cierre:** desde la app se vincula una cuenta contra companion-api en `dev`, y una venta muestra el estado del envío de su ticket.

### Fase 8: Escritorio con Tauri 2

**Estado:** ⬜ Pendiente

**Objetivo:** un shell que carga la build web y aporta solo lo que la web no puede hacer. Sin lógica de negocio en Rust.

- [ ] **8.1 Requisitos del equipo.** Rust, MSVC Build Tools y WebView2.
- [ ] **8.2 Shell de Tauri.** `tauri.conf.json` con la build web de la raíz como frontend, `lib.rs` con el registro de plugins y comandos, y `scripts/` que compila la web y la copia al shell.
- [ ] **8.3 Entornos.** Identificador de aplicación y archivo SQLite distintos por entorno.
- [ ] **8.4 Impresión.** `print_ticket` en impresora térmica (ESC/POS), con errores tipados. Si no hay impresora, devuelve un error que la interfaz pueda mostrar.
- [ ] **8.5 Cajón.** `open_cash_drawer`.
- [ ] **8.6 Respaldo.** Exporta el SQLite local a un archivo cifrado en la carpeta que elija el usuario. No es el respaldo principal, que es el de PostgreSQL.
- [ ] **8.7 Retorno del login.** `auth_callback.rs` recibe el retorno de Google por enlace profundo, abriendo el navegador del sistema. Sin webview embebido.
- [ ] **8.8 Puente único** en el frontend para llamar a los comandos.
- [ ] **8.9 El punto de venta imprime.** Al cobrar en escritorio, imprime el ticket y abre el cajón.
- [ ] **8.10 PowerSync en Tauri.** Probar el SDK (en alfa) y documentar qué funciona y qué no en un ADR dentro de `companion-api/docs`. Completar el ADR de cifrado local con la parte de Tauri.
- [ ] **8.11 Pruebas** de los comandos con una impresora simulada; rustfmt y clippy sin advertencias.
- [ ] **8.12 Instalador.** Workflow de GitHub Actions que genera el instalador de Windows y lo publica como artefacto.

**Criterio de cierre:** la app de escritorio abre la build web, los comandos de impresión, cajón y respaldo pasan sus pruebas con la impresora simulada, y el CI publica el instalador.

### Fase 9: Administración del negocio

**Estado:** ⬜ Pendiente

**Objetivo:** que el propietario del negocio administre a su gente y sus equipos desde la app.

- [ ] **9.1 Negocio y sucursales.** *(Parcial: los datos del negocio —logotipo, nombre, giro, zona horaria, teléfono y dirección— ya se editan en `/settings/business`, 2026-12-14. Faltan sucursales y propiedades.)* Datos del negocio, sucursales y propiedades configurables.
- [ ] **9.2 Usuarios e invitaciones.** Invitar por correo y elegir el rol al dar de alta; revocar el acceso.
- [ ] **9.3 Roles y permisos.** Ver los seis roles iniciales y crear roles propios.
- [ ] **9.4 Dispositivos.** Enrolar un dispositivo en una sucursal y revocarlo.
- [ ] **9.5 Cajeros con PIN.** Alta del PIN en el dispositivo y pantalla de entrada con PIN, con bloqueo tras intentos fallidos.
- [ ] **9.6 Alta de un negocio nuevo.** Registrarse sin invitación crea el negocio.
- [ ] **9.7 Pruebas** de cada pantalla y de sus permisos.

**Criterio de cierre:** se invita a un usuario como cajero, se enrola un dispositivo y ese cajero entra con su PIN y solo ve lo que su rol permite.

### Fase 10: Catálogo completo

**Estado:** ⬜ Pendiente

**Objetivo:** todo el catálogo que ofrece la Fase 10 de companion-api.

- [ ] **10.1 Códigos de barras** por variante.
- [ ] **10.2 Atributos y variantes.** Captura de un producto con colores y tallas.
- [ ] **10.3 Recetas y paquetes.**
- [ ] **10.4 Listas de precios.** El punto de venta toma el precio que corresponde.
- [x] **10.5 Carga masiva** desde un archivo, con el resultado fila por fila. Hecho el 2026-12-18 para productos y clientes con la pantalla genérica `ResourceImportScreen` (`/[module]/[resource]/import`). **Sin comprobar** en un dispositivo Android ni con un archivo real de Aronium, Eleventa o SICAR.
- [x] **10.6 Imagen del producto.** Se elige en el formulario, se sube a la API y se ve como miniatura en la lista (2026-12-14).
- [ ] **10.7 Pruebas.**

**Criterio de cierre:** se captura un producto con variantes y código de barras, y se vende leyéndolo en el punto de venta.

### Fase 11: Inventario

**Estado:** ⬜ Pendiente

**Objetivo:** ver y mover existencias desde la app.

- [ ] **11.1 Existencias** por sucursal, con alerta de existencia baja.
- [ ] **11.2 Ajustes y mermas.**
- [ ] **11.3 Conteo físico.** Captura con el lector, también sin conexión, y aplicación.
- [ ] **11.4 Traspasos.** Envío y recepción entre sucursales.
- [ ] **11.5 Historial** de movimientos de una variante.
- [ ] **11.6 Discrepancias** por resolver.
- [ ] **11.7 El punto de venta muestra la existencia.**
- [ ] **11.8 Pruebas.**

**Criterio de cierre:** un conteo capturado sin conexión se aplica al reconectar y la existencia en pantalla coincide con la del servidor.

### Fase 12: Caja, devoluciones, descuentos y lealtad

**Estado:** ⬜ Pendiente

**Objetivo:** completar el punto de venta.

- [ ] **12.1 Turno de caja.** Apertura con fondo y corte con importe contado. No se vende sin turno abierto.
- [ ] **12.2 Entradas y salidas de efectivo.**
- [ ] **12.3 Devoluciones** totales y parciales.
- [ ] **12.4 Descuentos y promociones** aplicados en el carrito.
- [ ] **12.5 Puntos de lealtad.** Saldo del cliente y canje al cobrar.
- [ ] **12.6 Pruebas.**

**Criterio de cierre:** un cajero abre turno, vende con descuento, devuelve una partida y cierra con el importe esperado correcto.

### Fase 13: Cotizaciones y pedidos

**Estado:** ⬜ Pendiente

- [ ] **13.1 Cotizaciones.** Captura, envío y conversión en venta.
- [ ] **13.2 Pedidos y apartados.** Con anticipo, y cobro como venta.
- [ ] **13.3 Pruebas.**

**Criterio de cierre:** una cotización se convierte en venta desde la app sin volver a capturar sus partidas.

### Fase 14: Compras

**Estado:** ⬜ Pendiente

- [ ] **14.1 Proveedores.**
- [ ] **14.2 Compras.** Captura y seguimiento.
- [ ] **14.3 Recepción** de mercancía, que sube la existencia.
- [ ] **14.4 Pruebas.**

**Criterio de cierre:** se recibe una compra desde la app y la existencia sube en pantalla.

### Fase 15: Empleados, comisiones y finanzas

**Estado:** ⬜ Pendiente

- [ ] **15.1 Empleados y puestos.**
- [ ] **15.2 Comisiones.** Reglas, consulta y pago por periodo.
- [ ] **15.3 Gastos.** Registro en segundos, con su categoría.
- [ ] **15.4 Cuentas por cobrar.** Venta a crédito, abonos y saldo del cliente.
- [ ] **15.5 Cuentas por pagar.**
- [ ] **15.6 Pruebas.**

**Criterio de cierre:** se vende a crédito, se registra un abono y el saldo del cliente se actualiza en pantalla.

### Fase 16: Suscripción y consumo

**Estado:** ⬜ Pendiente

- [ ] **16.1 Plan del negocio** y su consumo del mes.
- [ ] **16.2 Avisos de límite.** Mensaje claro cuando algo excede el plan o la suscripción venció.
- [ ] **16.3 Pruebas.**

**Criterio de cierre:** la app muestra el consumo del mes y el aviso al alcanzar un límite.

### Fase 17: Reportes y bitácora

**Estado:** ⬜ Pendiente

- [ ] **17.1 Tablero de inicio.** Ventas del día, existencia baja y cuentas por cobrar.
- [ ] **17.2 Reportes** de ventas, inventario, caja y cartera, con filtros y exportación.
- [ ] **17.3 Bitácora.** Consulta de quién cambió qué, con su antes y su después en un solo registro.
- [ ] **17.4 Pruebas.**

**Criterio de cierre:** cada reporte muestra en pantalla los mismos totales que entrega la API.

### Fase 18: Cierre y verificación

**Estado:** ⬜ Pendiente

**Objetivo:** comprobar, ejecutando, que cada criterio de aceptación de este repositorio se cumple.

- [ ] **18.1 Ejecutar cada criterio de aceptación** de la tabla siguiente.
- [ ] **18.2 Recorrido completo** en Android y en Windows: alta de negocio, catálogo, venta sin conexión, corte de caja y reportes.
- [ ] **18.3 CI en verde.**
- [ ] **18.4 README al día.** Las instrucciones para levantarlo corresponden al estado real.
- [ ] **18.5 Informe final** con resultados reales, riesgos y pendientes.

**Criterio de cierre:** todos los criterios marcados con evidencia, o reportados como no cumplidos con su error real.

## Criterios de aceptación

| # | Criterio | Fase | Cumplido |
|---|----------|------|----------|
| 1 | Los tipos TypeScript se generan del esquema OpenAPI de companion-api | 3 | ⬜ |
| 2 | Login con Google contra el emulador y navegación por permisos | 3 | ⬜ |
| 3 | Lista y formulario de productos hechos solo con `src/ui` y `src/resources` | 4 | ⬜ |
| 4 | Reglas de ESLint impiden que `src/modules` importe primitivas de `react-native` o escriba clases de Tailwind | 2 | ⬜ |
| 5 | Al perder la conexión la app muestra un aviso que el usuario confirma y, al reconectar, sincroniza sin duplicar operaciones | 5 | ⬜ |
| 6 | Una venta se cobra sin conexión y llega una sola vez al servidor | 6 | ⬜ |
| 7 | La cuenta de WhatsApp del negocio se vincula desde la app | 7 | ⬜ |
| 8 | `desktop/` compila un instalador de Windows y sus comandos de impresión, cajón y respaldo funcionan con una impresora simulada | 8 | ⬜ |
| 9 | Cada módulo de companion-api tiene sus pantallas, hechas con piezas genéricas | 9 a 17 | ⬜ |
| 10 | CI en verde y el README explica cómo levantarlo | 18 | ⬜ |

## Preguntas abiertas

1. **Registro de la app de Android en Firebase (Fase 3).** El propietario la registra en el proyecto de Firebase de companero-rol con el paquete `com.mitsu.companion`. La huella SHA-1 se agrega después, cuando exista la build (subfase 3.6). `dev` usa el emulador y no depende de esto. *(2026-12-20: registrada, con la huella de la firma de depuración propia, según el `google-services.json` que entregó el propietario.)*

Resueltas el 2026-12-13: solo Android por ahora; Firebase compartido con companero-rol; repositorio público y sin licencia; **la app se construye completa**, con punto de venta y todos los módulos; estilos con Tailwind; un solo paquete de Android para todos los entornos, `com.mitsu.companion`; **compatibilidad de Tailwind (subfase 2.1):** NativeWind 4.2.7 con Tailwind CSS 3.4.19 sobre Expo SDK 58, comprobado en web y en un teléfono Android (detalle y plan alterno en [docs/dependencias.md](docs/dependencias.md)).

## Lo que no se debe hacer

- No crear componentes propios dentro de un módulo.
- No escribir clases de Tailwind ni estilos fuera de `src/ui`.
- No escribir a mano tipos que ya existan en el contrato OpenAPI.
- No poner lógica de negocio en Rust.
- No ofrecer borrar registros: solo inactivar.
- No guardar en el dispositivo teléfonos ni correos de personas.
- No subir `google-services.json` ni ningún archivo de credenciales.
- No agregar una dependencia sin decir por qué se necesita.
- No reportar éxito sin haber corrido las pruebas. Si algo falla, se reporta con el error real.
- No agregar facturación electrónica ni CFDI.
- No crear scripts ni infraestructura de despliegue.
- No poner a ninguna IA como autora o coautora de un commit.

## Bitácora

Una línea por sesión de trabajo: fecha, fase y qué cambió.

- 2026-12-13 · Flujo de trabajo · Registrada la sincronización segura con el remoto al recibir cada prompt; `fetch` completado, sin commits remotos pendientes ni divergencia. Conservados los cambios locales de preparación del entorno; sin commit ni push.

- 2026-12-13 · Preparación del entorno · Verificados Node/npm y el generador Expo; instalado OpenJDK 17 portátil y agregado activador local para Java y Android. La API dispone de PostgreSQL portátil sin Docker. No se creó el proyecto Expo, no se cerraron fases y no se publicó ningún cambio.

- 2026-12-13 · Preparación · Se creó este tablero con 7 fases y sus subfases.
- 2026-12-13 · Fase 1 · Decisiones del propietario: solo Android, Firebase compartido con companero-rol, sin licencia, commits con el formato `ADD:`, `MOD:`, `FIX:`, `UPD:`, `DOC:`, y la cuenta de WhatsApp se configura desde la app. Se inició el repositorio local con su primer commit.
- 2026-12-13 · Fase 1 · El propietario decidió que la app se construye **completa y funcional**, no como esqueleto, y que los estilos van con Tailwind. El tablero pasó a 18 fases: se agregaron el punto de venta, la administración del negocio y las pantallas de todos los módulos. Se fijó el nombre de paquete de Android, `com.mitsu.companion`. Se publicó el repositorio en GitHub.
- 2026-12-13 · Fases 1 y 2 · Proyecto Expo SDK 58 con Expo Router, TypeScript estricto y web; ESLint, Prettier, Jest, husky y CI (subfases 1.3 a 1.7; falta 1.8). Sistema de diseño: tema en Tailwind con NativeWind 4.2.7, componentes de `src/ui` con sus pruebas, `t()` de i18n, configuración por `EXPO_PUBLIC_*`, reglas de ESLint de arquitectura y la muestra de componentes como pantalla inicial (subfases 2.2 a 2.9). Lint, tipos y 232 pruebas en verde; la web exporta y abre sin errores. Pendiente: comprobar en un dispositivo Android (2.1). El paquete de Android queda en uno solo, `com.mitsu.companion`, sin sufijos por entorno.
- 2026-12-13 · Fases 3 y 4 · Tipos generados del OpenAPI (`npm run api:types`), cliente de la API con renovación de sesión, sesión con Google (`core/auth`: intercambio, registro del negocio, elección de negocio, cierre), permisos (`useCan`, `<Can>`), menú y rutas protegidas. Pantallas genéricas en `src/resources` (lista, formulario con react-hook-form y zod, detalle) y los módulos `catalog`, `customers` y `sales` solo con configuración: productos con variantes e impuestos, lista de precios, categorías, impuestos, clientes y formas de pago. 304 pruebas en verde, lint y tipos limpios. **No se ha corrido contra la API real:** el login con el emulador de Firebase quedó sin probar y el de Android no está hecho; las capturas de pantalla se tomaron con respuestas simuladas de la API.
- 2026-12-14 · Fases 2, 3, 4, 9 y 10 · Por decisión del propietario: la sesión del navegador pasa a una cookie `HttpOnly` (nada de tokens en `localStorage`); rediseño completo con tema oscuro de fábrica (negro y morado neón) y tema claro, animaciones y logotipo; perfil con foto o icono, portada y tema guardados en la cuenta; datos del negocio con logotipo; imagen en los productos y alta de categorías desde el formulario del producto. Dependencia nueva: `expo-image-picker` (selector de fotos de Android). Lint y tipos limpios, 530 pruebas en verde, y exportan web y Android. **Comprobado en un navegador real** contra el emulador de Firebase y la API de `dev` (entrada, registro, negocio, categoría, producto con imagen, perfil, cambio de tema, teléfono y salida). **Sin comprobar:** nada de esto se ha visto en un dispositivo Android.
- 2026-12-18 · Clientes, crédito y catálogo · Por pedido del propietario: pantallas de créditos (otorgar con plazo, abonar, cancelar sin abonos y ver el ticket), en el cliente el crédito con su límite y su tasa, el VIP con su descuento y la tarjeta de consumo de contado y a crédito; alta y cambio de negocio desde el perfil; producto rápido (solo nombre y precio, sin impuestos ni SKU a mano). La capa genérica ganó campos condicionales, fechas, permisos por campo, acciones, documentos y resúmenes del detalle. Lint y tipos limpios, 560 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Catálogo y crédito · Por pedido del propietario: productos en mosaicos de color con filtro por categoría (sin foto se dibuja un icono según el producto sobre el color de su categoría); en el alta del producto se sugiere la categoría y la marca por el nombre, el precio se captura como costo, ganancia en % y precio de venta (cada uno recalcula al otro) y la presentación se arma combinando palabras sugeridas; campo Marca con alta rápida y menú de marcas. En Finanzas, «Clientes con crédito» con saldo y disponible, y en el cliente sus créditos con el botón «Dar crédito». La capa genérica ganó mosaicos, filtros de lista, sugerencias del formulario, campos calculados, listas relacionadas y enlaces del detalle. Lint y tipos limpios, 591 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Fase 10.5 · Por pedido del propietario: importar productos y clientes desde Excel o CSV (Aronium, Eleventa, SICAR u otra hoja). Botón «Importar» en la lista para quien puede crear; la pantalla genérica `ResourceImportScreen` muestra cómo se reconocieron las columnas (se pueden corregir y se vuelve a revisar), qué pasará con cada fila (nuevo, ya existía o con error, los errores primero) y guarda solo al confirmar. Nuevos en `src/ui`: `FileButton` (en web un `<input type="file">`; en Android el selector de documentos); `fileForm` sustituye a `imageForm` y acepta datos extra. Dependencia nueva: `expo-document-picker` 58.0.5. Lint y tipos limpios, 603 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Catálogo · Por pedido del propietario: el mosaico del producto muestra sus presentaciones bajo el nombre (`detail` en `Tile` y en `TileConfig`), y el detalle muestra el dinero con dos decimales y los demás números sin ceros de relleno (`formatDecimal`). Lint y tipos limpios, 605 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Fase 10.5 · Si al archivo le falta una columna obligatoria, la importación lo avisa y deja elegirla en vez de mostrar solo el error. Lint y tipos limpios, 606 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Fase 10.5 y catálogo · Por pedido del propietario: cada fila de la importación tiene «Corregir», que abre una ventana con los datos que se pueden cambiar (precio, producto o servicio, categoría, marca…) y las opciones que da la API; la fila queda «Corregida», se revisa con «Revisar N correcciones» y las correcciones viajan también al guardar (`ImportRowDialog`, `importCorrections`, opciones `static` en `OptionsSource`). En el producto, el interruptor «Es un servicio». El mosaico muestra la marca sobre el nombre (`overline` en `Tile` y en `TileConfig`). Lint y tipos limpios, 614 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Catálogo · Por pedido del propietario: al capturar el nombre, si suena a servicio («CURP», «Copia», «Duplicado de llave»), el formulario ofrece «Parece que sí: Es un servicio» (la sugerencia `is_service` de la API; los interruptores ganan sugerencia en `ResourceFields`). Lint y tipos limpios, 615 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Fase 5 · Operación sin conexión con PowerSync (`@powersync/web` 2.7.2 y `@powersync/react-native` 2.4.4 con `op-sqlite`; `@powersync/react` no hizo falta). `src/core/sync` (esquema desde la configuración `local` de cada recurso, lectura y escritura locales, subida agrupada por registro, avisos de conexión perdida y de cambio descartado) y `src/resources` leen y guardan en el dispositivo cuando el recurso es local, también sin red (`networkMode: 'always'`). Categorías, marcas y productos ya son locales. Prueba de extremo a extremo en Chrome contra la API y PowerSync de `dev`: aviso confirmado, edición sin conexión y una sola aplicación en el servidor. Pruebas con un SQLite real en memoria (`node:sqlite`). Lint y tipos limpios, 639 pruebas en verde. Pendientes: 5.6 y Android; 5.7 propuesta en el ADR 0005 de companion-api. Sin commit ni push.
- 2026-12-18 · Fase 5 · Prueba de dos negocios en el mismo navegador con una edición en cola. Encontró un cruce: si la cuenta 1 cerraba el navegador sin salir, la cuenta 2 abría la misma base y subía la edición de la cuenta 1 con su propia sesión (la API la rechazó por el aislamiento entre negocios y la cuenta 2 vio el aviso). Arreglo: una base por persona y negocio, y borrarla solo al cerrar sesión; al cambiar de negocio la anterior conserva su cola. Comprobado de nuevo en Chrome: la cuenta 2 ve 0 productos y no sube nada, y la edición sube una vez cuando vuelve la cuenta 1. 5.8 y 5.9 quedan parciales (web comprobada, Android pendiente). Lint y tipos limpios, 642 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Fase 5 · Regresión del cambio de negocio en la misma pestaña con una operación pendiente en la base anterior. Falló: en el primer dibujo con la sesión del negocio 2 la app todavía entregaba la base del negocio 1; además, la sesión ponía el token nuevo antes que el resumen, y una subida que viajaba durante el cambio se habría repetido con el token nuevo tras renovar. Arreglos, solo de esa transición: la base se entrega solo si es del dueño de la sesión; la base anterior no pide token ni sube si la sesión ya no es de su dueño (se revisa justo antes de cada envío); `SessionStore` cambia token y resumen a la vez; el cliente de la API no repite una petición tras renovar si `retryIf` dejó de cumplirse. Cada arreglo tiene su prueba, y quitarlo la hace fallar. Al volver al negocio original la operación sube una vez. En Chrome los casos A, B y C siguen igual. Lint y tipos limpios, 646 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Fase 5 · Regresión con el catálogo y los proveedores reales de la app (`AppProviders`, `SyncProvider` con los recursos locales de `ProtectedLayout` y la lista de productos): con la lista del negocio 1 en caché, al cambiar al negocio 2 en la misma pestaña con los mismos filtros. Falló: con la sesión del negocio 2 y su base abierta, la pantalla mostraba el producto del negocio 1 desde el caché de React Query, que no sabía de quién era. Arreglo en el límite de sesión: `AppProviders` usa un caché por persona y negocio y descarta el anterior al cambiar, también al cerrar sesión (sustituye a `ClearCacheOnSignOut`). La prueba revisa la pantalla en cada dibujo, con la consulta del negocio 2 detenida; sin el arreglo falla. Las pruebas de la cola y del reintento siguen igual. Lint y tipos limpios, 647 pruebas en verde. Sin commit ni push.
- 2026-12-18 · Fase 2 · Subfase 2.1 comprobada en Android: compilación de depuración (`expo prebuild` y Gradle, solo arm64-v8a) instalada y abierta en un teléfono HONOR JDY-LX3 con Android 16, con Metro y los servicios de `dev` por `adb reverse`. Arranca sin errores en la pantalla de inicio de sesión y las clases de NativeWind se ven igual que en Chrome, medidas en las capturas. El emulador de la computadora no arranca: le falta la aceleración por hardware. Se corrigió que, en compacto, el cambio de tema de `AuthLayout` quedaba debajo de la barra de estado: los controles van dentro de un hijo que ya empieza bajo el margen seguro, como en expandido, sin sumar el margen dos veces; la prueba nueva falla sin el arreglo y con el margen doble. Tipos limpios y 651 pruebas en verde. `npm run lint` falló primero porque Prettier revisaba la carpeta generada `android/` (175 archivos con avisos, ninguno del proyecto); con `/android/` en `.gitignore`, `.prettierignore` y los ignorados de ESLint pasa sin avisos, con la carpeta presente, y Git la ignora. Sin commit ni push.
- 2026-12-18 · Fase 3 · Subfase 3.3 en Android contra el emulador de Firebase y companion-api en `dev`, en el HONOR: `identity.ts` entra con la cuenta de `EXPO_PUBLIC_FIREBASE_EMULATOR_ACCOUNT` por `signInWithCredential` (el mismo paso que seguirá al selector nativo), sin guardar la sesión de Firebase, y entrega el token a `SessionStore`, que lo cambia en `/auth/exchange/` y guarda el de renovación en `expo-secure-store`. Comprobado: entrada, menú igual al que dan los 54 permisos del Propietario, restauración al reabrir y salida. El flujo web no cambió y se volvió a comprobar en Chrome. En el modo de desarrollo, el aviso de LogBox por `ImageBackground` tapa el pie del menú y no deja tocar «Cerrar sesión»; la salida se probó con «JS Dev Mode» apagado, que se volvió a encender después. Sin dependencias nuevas. Lint y tipos limpios, 659 pruebas en verde. Pendiente: el selector nativo y la huella en Firebase (3.6). Sin commit ni push.
- 2026-12-20 · Fase 3 · Subfase 3.3 en Android con permisos limitados, contra el emulador de Firebase y la API de `dev`, en el HONOR: el Propietario de prueba invitó a `almacen@example.com` con el rol Almacenista (4 permisos, todos de ver el catálogo) y esa cuenta entró con «Continuar con Google» (`/auth/exchange/` 200, que aceptó la invitación). El menú muestra Inicio, Productos, Lista de precios, Categorías, Marcas y Mi perfil, y oculta Clientes, Clientes con crédito, Créditos, Formas de pago y Mi negocio, igual que lo que da `buildMenu` con sus permisos. Se aclaró que la configuración de Firebase se valida al iniciar sesión, no al abrir la app. La 3.3 sigue parcial (falta el selector nativo) y la 3.6 abierta. Sin cambios de código. Sin commit ni push.
- 2026-12-20 · Fase 3 · Subfases 3.3 y 3.6 · Selector de cuentas de Google en Android: `identity.ts` abre el selector del sistema con `@react-native-google-signin/google-signin` 17.0.0 (MIT, la API original gratuita; fila nueva en `docs/dependencias.md`) y cambia el token de la cuenta elegida por el de Firebase con el mismo `signInWithCredential` que usa el emulador; `SessionStore` y `/auth/exchange/` no cambian. No conserva la sesión de Google ni la de Firebase. Cerrar el selector no es un error; sin servicios de Google Play, o sin `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, avisa qué falta. Con el emulador sigue entrando con la cuenta de prueba, sin selector, y la web no cambió (su paquete no incluye la biblioteca). Los errores de configuración que se validan al iniciar sesión ahora muestran su propio texto en la pantalla de acceso. `google-services.json` se toma de una copia local con `GOOGLE_SERVICES_JSON` al generar `android/`, y no se sube. La huella de la firma de depuración propia (`46:A5:2B:53:…:A6:23`) aparece registrada en ese archivo para `com.mitsu.companion`: la 3.6 queda cumplida. APK de desarrollo firmado con esa llave y comprobado con `apksigner` (misma SHA-1, esquema v2, `com.mitsu.companion`, arm64-v8a), guardado en `%LOCALAPPDATA%\COMPANION\apk\app-debug-selector-google-2026-12-20.apk`. Lint y tipos limpios, 669 pruebas en verde, y tres mutaciones del proveedor detectadas por las pruebas. La 3.3 sigue parcial: falta comprobar el selector en el HONOR con una cuenta real. Sin instalar nada en el teléfono. Sin commit ni push.
- 2026-12-20 · Fase 3 · Subfases 3.3 y 3.6 · Selector nativo comprobado en el HONOR: antes de reinstalar se verificó el dispositivo (JDY-LX3) y que las bases locales no tuvieran cambios sin subir (`ps_crud` vacía en las dos). Se desinstaló `com.mitsu.companion` y se instaló `app-debug-selector-google-2026-12-20.apk`. Con la app y la API de `dev` apuntando temporalmente al proyecto real de Firebase, sin emulador (sus `.env.dev` se respaldaron antes en `%LOCALAPPDATA%\COMPANION\respaldo-config-2026-12-20`), «Continuar con Google» abrió el selector de cuentas del sistema. El primer intento falló sin llegar a la API porque el teléfono no tenía internet (la app mostró un error genérico; conviene un mensaje de falta de conexión). Con datos activos, `POST /auth/exchange/` respondió 409 `registro_requerido` después de validar la identidad; el intercambio es atómico y no dejó registros en la base de `dev`. Se salió del formulario sin enviarlo, se restauraron los dos `.env.dev` (idénticos al respaldo) y la API y Metro volvieron a `demo-companion` con el emulador. El APK nuevo queda instalado. La 3.6 queda cerrada y la 3.3 parcial hasta obtener una sesión con una cuenta real vinculada a un negocio de prueba. Sin cambios en la consola de Firebase. Sin commit ni push.
- 2026-12-20 · Fase 3 · Subfase 3.3 comprobada en Android con una cuenta real: se cerró la sesión de prueba que había en el HONOR (`/auth/logout/`, 204) y la propietaria de prueba de «Negocio de prueba dos» invitó en `dev`, por `POST /invitations/` y contra el emulador, una cuenta real de Google con el rol Almacenista (201; el servicio solo guarda la invitación y no envía correos). Con la app y la API apuntando temporalmente al proyecto real de Firebase, sin emulador, la cuenta se eligió en el selector del sistema: `POST /auth/exchange/` respondió 200, la invitación quedó aceptada en la base y la app abrió «Negocio de prueba dos» con el rol Almacenista al pie del menú y las entradas Inicio, Productos, Lista de precios, Categorías, Marcas y Mi perfil. Se cerró la sesión (`/auth/logout/`, 204), se restauraron los dos `.env.dev` (idénticos al respaldo) y la API y Metro volvieron a `demo-companion` con el emulador. Para tocar «Cerrar sesión» se apagó «JS Dev Mode» (el aviso de LogBox tapa el pie del menú) y se volvió a encender al terminar. Sin cambios de código ni en la consola de Firebase. Sin commit ni push.
- 2026-12-20 · Fase 2 · Subfase 2.10 revisada en Android: en el HONOR, con el APK ya instalado y `dev` con el emulador (`almacen@example.com`, Almacenista de Papelería Josué). Se revisaron el acceso, Inicio, el menú, «Mi perfil» y la muestra (`/showcase`) en oscuro y en claro; el neón se midió con capturas sucesivas (cambian entre 130 y 1867 píxeles en el marco, el divisor y la muestra) y la entrada de Inicio con una grabación de pantalla. «Reducir movimiento» se probó poniendo en 0 las tres escalas de animación del sistema, como hace «Quitar animaciones»: con solo `animator_duration_scale` en 0 el neón seguía moviéndose porque Reanimated 4.7.1 lee `transition_animation_scale`; con las tres en 0 el neón queda quieto (0 píxeles cambian) e Inicio aparece sin transición. Defectos vistos, sin corregir: el subtítulo de `Cover` en «Mi perfil» se corta a la derecha en los dos temas (alcance de la 2.10, por eso sigue abierta); y la pantalla «Productos» no se desplaza en Android con ningún gesto, así que las tarjetas de abajo quedan cortadas, mientras que «Marcas» sí se desplaza (pertenece a la Fase 4; después se vio que era un falso positivo, ver la entrada de la Fase 4 de este día). El cambio de tema en sesión guarda la preferencia en la cuenta (`PATCH /auth/me/`); se dejó otra vez en Oscuro. Al terminar se restauraron las escalas del teléfono (`animator_duration_scale` sin valor y las otras dos en 1.0), se volvió a encender «JS Dev Mode», que se apagó porque el aviso de LogBox tapa el pie del menú, se borraron las grabaciones del teléfono y la sesión quedó abierta como al principio. Sin cambios de código. Sin commit ni push.
- 2026-12-20 · Fase 2 · Subfase 2.10 comprobada: se corrigió el subtítulo recortado de la portada en «Mi perfil». El `Stack` del nombre y el rol no ocupaba el ancho libre junto al `Avatar` y en Android el texto se salía de la portada; con `grow`, como en Inicio, salta de línea. Para verlo, el negocio de `dev` se renombró temporalmente a «Papelería, Mercería y Regalos Josué del Centro». En el HONOR, a 360 dp, el subtítulo se lee completo en tres líneas en oscuro y en claro. En web, en Chrome, cabe en la portada a 360 px (tres líneas) y a 1280 px (una línea), en los dos temas, sin desbordarse. Después se devolvió el nombre «Papelería Josué»; el disparador de auditoría dejó la fecha de actualización del negocio en la de ese cambio, y la bitácora no registró nada. La cuenta quedó en tema Oscuro y las sesiones web de prueba se cerraron. Prueba nueva en `settings.test.tsx`, que falla sin el arreglo. Lint y tipos limpios y 670 pruebas en verde. El desplazamiento de «Productos» en Android queda para la Fase 4 (resultó un falso positivo; ver la entrada siguiente). Sin commit ni push.
- 2026-12-20 · Fase 4 · Lista de productos en Android: el supuesto fallo de desplazamiento de «Productos» fue un falso positivo. Con 2 productos el contenido medía 1412 px y cabía en los 1434 px útiles del HONOR, así que no había nada que desplazar, y lo que parecían tarjetas cortadas era el aviso de LogBox encima. Para reproducirlo, la propietaria de prueba creó por la API 14 productos «PRUEBA DESPLAZAMIENTO 01» a «14» en `dev` (16 en total, que siguen activos). Con ellos la lista se desplaza, se llega al último mosaico y se abre, y «Marcas» sigue desplazándose. Al hacerlo apareció el defecto real: `Tile` pedía `h-36`, pero la escala de espaciado de `tailwind.config.js` no tenía `36`, así que la clase no generaba estilo en ninguna plataforma. En teléfono el mosaico quedaba sin alto fijo, con su interior en `flex-1`. En Android salían alturas dispares: unos de 87 dp y otros (03, 04 y 07 a 10) colapsados hasta mostrar solo el precio, con un hueco de unos 500 px bajo el último. En web a 360 px medían 86 o 102 px; en pantalla grande `expanded:h-40` sí existía. Se añadió `36: '144px'` a la escala. Verificación: en el HONOR los 16 mosaicos miden 288 px (144 dp), con y sin foto, y muestran nombre y precio; la lista termina sin hueco y el último mosaico abre su detalle. En Chrome a 360 px los 16 miden 144 px y a 1280 px conservan los 160, con nombre y precio dentro en los dos anchos. A 360 px el navegador parte la palabra «DESPLAZAMIENTO» del nombre de prueba porque no cabe en una línea. Prueba nueva en `nativeStyles.test.tsx`: compila el CSS real de NativeWind para Android y exige 144 de alto en compacto y 160 en expandido; falla sin el valor nuevo. Lint y tipos limpios y 671 pruebas en verde. Para las capturas limpias se apagó «JS Dev Mode» y se volvió a encender. La Fase 4 sigue abierta hasta comprobar el formulario de productos contra la API en `dev`. Sin commit ni push.
- 2026-12-20 · Fase 4 · Formulario de productos contra `dev` y cierre de la fase: con `prueba@example.com`, Propietaria de Papelería Josué (el Almacenista solo consulta el catálogo). Primer intento en Chrome: el alta de «PRUEBA FORMULARIO FASE 4» con la presentación «Pieza», precio 25.50 y sin costo se rechazó con «`cost`: Este campo no puede ser nulo». El formulario no envía un número opcional vacío, pero la cola rearma cada presentación desde su fila de SQLite y mandaba `cost: null`; la API solo acepta nulo en `name` y `sku`, y el costo es `NOT NULL DEFAULT 0` en la base. No quedó nada en la API. Arreglo sin cambiar el contrato: una columna local puede declarar `omitWhenNull`, y entonces sin valor no se sube; el catálogo lo declara solo para el costo de la presentación. Un costo capturado, incluido 0, sigue viajando, y `name` y `sku` siguen viajando como `null`. El aviso de rechazo dice ahora «El servidor no guardó el cambio: …», que vale con o sin conexión; decía «Un cambio que hiciste sin conexión», aunque hubiera conexión. Prueba nueva en `sync.test.ts`: guarda en SQLite un producto con la configuración real del catálogo, una presentación sin costo y otra con costo 0, y revisa la subida; falla sin el arreglo. Segundo intento en Chrome: la subida no lleva `cost` y la API la acepta. Por lectura de la API hay un solo producto con ese nombre, con el mismo id que generó la app (`bc60ac3d-…`), versión 1, y una sola variante (`335364ce-…`, SKU P000016, precio 25.50, costo 0.0000); el negocio pasó de 16 a 17 productos activos. En el HONOR, con la misma cuenta, el producto aparece al final de la lista; se abrió, el formulario de edición mostró costo 0 y precio 25.5, y el precio se cambió a 32.75. Hubo una sola subida, con respuesta 200 y sin aviso. La API conserva el mismo producto y la misma variante, ahora con precio 32.75, costo 0.0000 y versión 2; sigue habiendo un solo registro con ese nombre y 17 activos. Para entrar con la Propietaria en el teléfono se cambió temporalmente la cuenta del emulador en `.env.dev` y se reinició Metro; después se restauraron la cuenta, la sesión del Almacenista y «JS Dev Mode», que se apagó para alcanzar «Cerrar sesión». El producto de prueba queda activo en `dev`. Lint y tipos limpios y 672 pruebas en verde. Se cierra la Fase 4. Sin commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.8 comprobada en Android: en el HONOR, con el APK instalado y `dev` con el emulador, como `prueba@example.com` (Propietaria de Papelería Josué; el Almacenista no puede editar). Antes, en la API, «PRUEBA FORMULARIO FASE 4» (`bc60ac3d-…`) tenía `version` 1 y su presentación (`335364ce-…`) precio 32.75 y `version` 2, con 2 llaves de idempotencia. Con el detalle abierto se quitaron los `adb reverse` de la API (8010) y de PowerSync (8080), dejando Metro (8081) y el emulador (9099). Quitar la regla no cierra las conexiones que ya estaban abiertas, y la app seguía conectada: hubo que reiniciar el servidor de adb y volver a abrir solo 8081 y 9099. A los pocos segundos salió el aviso «Sin conexión» y se confirmó con «Seguir trabajando». Sin conexión se editó el precio a 41.20 y se guardó; el detalle mostró el precio nuevo. En una copia de la base del teléfono (leída con `run-as` y borrada después) la cola `ps_crud` tenía una transacción con el cambio del producto, que lleva la versión 1 que conocía, y el de la presentación con `precio` 41.20. La API no recibió ninguna petición del teléfono y seguía con 32.75. Al volver a abrir 8010 y 8080, la app subió la cola sola: una sola petición `POST /sync/upload/`, con respuesta 200 y sin aviso. En la API, el mismo producto, sin duplicados y con 17 activos: la presentación quedó con precio 41.20, costo 0.0000 y `version` 3 (subió una sola vez); el producto siguió en `version` 1, porque solo cambió su presentación. Hubo una sola llave nueva (`<cliente>:3`). La cola del teléfono quedó vacía y bajó la `version` 3. Para entrar con la Propietaria se cambió temporalmente la cuenta del emulador en `.env.dev` y se reinició Metro; para las capturas se apagó «JS Dev Mode». Al terminar se restauraron la cuenta, Metro, la sesión del Almacenista, «JS Dev Mode» y los cuatro `adb reverse`; las escalas de animación no se tocaron. Documentado en `companion-api/docs/sincronizacion-en-dispositivos.md`. La Fase 5 sigue abierta por la 5.6 y la 5.7. Sin cambios de código. Sin commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.6 en Android: permisos sin conexión. `SessionStore` guarda con `expo-secure-store`, junto al token de renovación, el resumen de la sesión sin el correo, atado al entorno, la sesión, la persona y el negocio (al leerlo se descarta si no coincide; al escribir, primero se borra el anterior). Al abrir en frío se usa solo si falla la conexión; si la API rechaza la sesión se cierra con su aviso y se borra, y al cerrar sesión también. Al volver la red, `SyncProvider` renueva la sesión y aplica los permisos vigentes antes de pedir el token y subir. La web no cambia. Pruebas nuevas: apertura sin red, con red, sin resumen, reconexión, rechazo, cierre de sesión sin red, cambio de negocio y de persona, y el almacén de Android (`tokenStorage.test.ts`); la de `SyncProvider` falla sin el cambio. En el HONOR, como Almacenista, con «JS Dev Mode» apagado para las capturas: con la app detenida se quitaron los `adb reverse` de la API (8010) y de PowerSync (8080) y se comprobó que no quedaban conexiones; la app reabrió en frío con su menú, la lista de 17 productos y el detalle de «PRUEBA FORMULARIO FASE 4» (precio 41.20), sin opciones de edición, y la API no recibió ninguna petición. Al volver a abrir 8010 y 8080 llegaron `POST /auth/refresh/` 200 y después `POST /sync/token/` 200, y la sesión siguió abierta. Se restauraron «JS Dev Mode» y los cuatro `adb reverse`; las escalas de animación no se tocaron. Límites: un cierre de sesión hecho sin red y sin token de acceso no avisa al servidor; si la API rechaza la sesión, lo que no se haya subido se pierde, como antes. SQLCipher y el ADR 0005 quedan para la 5.7. Lint y tipos limpios, 688 pruebas en verde. Sin commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.6, corrección antes de guardarla: el token de renovación y el resumen se leen y guardan como una sola unidad en SecureStore (una llave por entorno, una escritura), con las operaciones del almacén en fila y un turno por apertura de sesión, para que dos aperturas cruzadas no mezclen el token de una cuenta con el resumen de otra. Las instalaciones con solo el token anterior siguen renovando en línea y pasan al formato nuevo al renovar. El resumen se usa solo ante un fallo de comunicación (`NetworkError`); los errores de SecureStore llegan como `StorageError`, y si no se puede leer o guardar la sesión no se abre, ni siquiera sin conexión, y se avisa. Pruebas nuevas: dos escrituras cruzadas, dos aperturas cruzadas (también con el guardado de la anterior fallando), fallo al guardar la sesión renovada, fallo al leer, error que no es de comunicación, y migración del formato anterior. Sin la fila, sin los turnos, con el resumen ante cualquier error o con el fallo al guardar tratado como de red, falla la prueba correspondiente. La web y la renovación antes de sincronizar no cambian. Lint y tipos limpios, 696 pruebas en verde. Falta repetir la prueba en el HONOR con el formato nuevo. Sin commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.6 cerrada. Dos regresiones nuevas, que fallaban antes del arreglo: una renovación que contesta después de cerrar sesión ya no la vuelve a abrir (la renovación guarda el turno de la sesión al salir y se descarta si cambió, sin escribir nada), y un borrado fallido al cerrar sesión seguido de un arranque en frío sin red ya no abre la sesión anterior, siempre que la marca haya podido guardarse (antes de borrar se pone la marca `companion_<entorno>_session_closed` en SecureStore; con la marca, la sesión guardada no se lee y se intenta borrar de nuevo; una sesión nueva la quita). La migración del token anterior se conserva. Sin el descarte por turno o sin la marca, falla la prueba correspondiente. Lint y tipos limpios, 699 pruebas en verde. En el HONOR, como Almacenista, con «JS Dev Mode» apagado para las capturas: el teléfono tenía el token en la llave del formato anterior; al abrir con conexión llegó `POST /auth/refresh/` 200 y en SecureStore quedó solo `companion_dev_session` en lugar de `companion_dev_refresh_token` (se listaron los nombres de las llaves, no sus valores). Con la app detenida se quitaron los `adb reverse` de la API (8010) y de PowerSync (8080) y se comprobó que no quedaban conexiones; reabrió en frío en Inicio con el menú del Almacenista, la lista de 17 productos y el detalle de «PRUEBA FORMULARIO FASE 4» (precio 41.20), sin opciones de edición, y la API no recibió ninguna petición. Al volver a abrir 8010 y 8080 llegaron `POST /auth/refresh/` 200 y después `POST /sync/token/` 200, y la sesión siguió abierta. En el teléfono queda la llave `companion_dev_session_summary` de la versión de prueba anterior, que nunca se publicó; el código no la lee. Se restauraron «JS Dev Mode» y los cuatro `adb reverse`; las escalas de animación no se tocaron. SQLCipher y el ADR 0005 quedan para la 5.7. Sin commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.7, prueba local de Android: en una copia aparte del proyecto (`%LOCALAPPDATA%\COMPANION\c57`), con `"op-sqlite": { "sqlcipher": true }` solo en esa copia, el APK de depuración para arm64-v8a compiló en 12 minutos con `@powersync/react-native` 2.4.4 y `@op-engineering/op-sqlite` 18.2.5 («[OP-SQLITE] using sqlcipher.»). El APK lleva SQLCipher 4.19.0 (SQLite 3.53.4, con `cipher_version` y `sqlcipher_export`) y OpenSSL 3.3.2; el APK actual no trae ninguno. No se instaló: el emulador `Medium_Phone` no arranca porque la PC no tiene la virtualización activa, y el APK conserva el paquete `com.mitsu.companion`, así que en el HONOR reemplazaría la app instalada, que quedó intacta. Quedan sin comprobar la reapertura sin conexión con la llave de SecureStore y que el archivo no se lea sin ella. En el ADR 0005 de companion-api quedaron lo comprobado, las dos formas de tener un destino aislado, la propuesta para pasar de la base actual a una cifrada sin perder la cola y la nota corregida sobre la compilación de Android. La 5.7 sigue abierta. Sin cambios de código. Sin commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.7, base cifrada en el HONOR: se aplicó en companion-api el parche del ADR 0005 (`git apply --check` sin errores; el SHA-256, el paquete y la arquitectura que cita se confirmaron con el APK antes de recompilar). En la copia `c57` se compiló un APK de prueba con el paquete `com.mitsu.companion.prueba` («Companion prueba 5.7»), las mismas versiones de PowerSync y op-sqlite con SQLCipher, el JS dentro del APK, sin permiso de internet, sin el esquema `companionmitsu` y sin el complemento de Google, que impedía compilar con ese paquete. Se instaló junto a la app; Play Protect ofreció enviarla a Google y se eligió «No enviar». Primera apertura: llave de 32 bytes en SecureStore (solo se mostró su longitud), base `companion_prueba_cifrado.db`, un registro ficticio y su `PUT` en `ps_crud`; `cipher_version` 4.19.0 community. Reapertura en frío sin conexión: el mismo registro y la misma operación en cola; sin llave o con otra llave, op-sqlite responde «file is not a database». Una copia del `.db`, `-wal` y `-shm` no se lee con SQLite 3.50.4 («file is not a database») y no deja ver texto en claro; las copias se borraron. La app principal quedó igual: instalación, sesión y bases. La app de prueba sigue instalada. La 5.7 sigue abierta. Sin cambios de código en el repositorio. Sin migraciones, commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.7, app completa con base cifrada en `dev`: en la copia `c57` se compiló la app completa con otro paquete, `com.mitsu.companion.cifrada` («Companion cifrada 5.7»), con release depurable y el JS dentro, sin el complemento de Google ni el esquema `companionmitsu`, e internet limitado por configuración de red a `localhost` y `127.0.0.1` (la API, PowerSync y el emulador de Firebase llegan por `adb reverse`); solo lleva las variables de `dev` y la cuenta `prueba@example.com`, sin tocar Firebase real. La llave de cada base sale de `expo-crypto` 58.0.9 (`getRandomBytes(32)`, instalado solo en la copia), se guarda en SecureStore y llega a PowerSync en `sqliteOptions.encryptionKey`; nunca se mostró. APK de 43.4 MB, SHA-256 `e6449272…f029`; Play Protect: «No enviar». 1) Descarga inicial en la base cifrada (SQLCipher 4.19.0 community): 17 productos, cola vacía. 2) Sin acceso a la API ni a PowerSync, el precio de «PRUEBA FORMULARIO FASE 4» pasó de 41.20 a 43.10; la cola quedó con 2 entradas de una transacción; tras detener y abrir en frío sin conexión, la base abrió con su llave y conservó el precio y la cola, y la sesión se restauró sin red. 3) Al reconectar: `/auth/refresh/`, `/sync/token/` y una sola `/sync/upload/`, todas 200; cola vacía. En la API la misma presentación (`335364ce-…`) quedó en 43.10, `version` 3 → 4, con una sola llave de idempotencia nueva; sigue un solo producto con ese nombre y 17 activos. Una copia del `.db` y el `-wal` no se lee con SQLite 3.50.4 y no deja ver texto en claro; se borró. La app principal y la de prueba sin conexión conservan sus instalaciones, sesiones y bases. Los tres APK quedan guardados fuera del repositorio. Lo comprobado y lo que falta, en el ADR 0005. La 5.7 sigue abierta. Sin cambios de código en el repositorio. Sin migraciones, commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.7, cifrado en el código y cierre de sesión: con autorización del propietario se agregó `expo-crypto` 58.0.9 (`docs/dependencias.md`). `openDatabase` ahora es asíncrona y entrega la base ya iniciada, o bloqueada con su motivo. Con `EXPO_PUBLIC_LOCAL_DB_ENCRYPTION=sqlcipher` (solo `dev`; vacía en `.env.dev.example`) y SQLCipher en la compilación, `src/core/sync/databaseKey.ts` decide: con llave en SecureStore, abre cifrada; sin llave, mira el archivo sin crearlo (op-sqlite con `failOnCreate`): si no existe, crea una llave de 32 bytes con `getRandomBytesAsync(32)`, la guarda y la relee; si está en claro, la abre igual, sin migrarla; si está cifrado, no lo abre ni lo toca. Sin la variable, todo queda como antes. `SyncProvider` muestra el estado cuando la base no abre («Falta la llave…» o «no abrió») sin conectarse. Al cerrar sesión, una base cifrada con guardados sin subir se cierra y conserva con su llave, con un aviso que cuenta transacciones; con la cola vacía se vacía, se cierra y se borran el archivo (sin dejar `-wal`) y su llave. La base en claro se borra como antes. Pruebas: 20 nuevas (719 en total); lint y tipos sin errores. Compilación normal `com.mitsu.companion` de depuración: compila con `expo-crypto` y sin SQLCipher, no se instaló. En el HONOR, con la compilación de prueba `com.mitsu.companion.cifrada2` («Companion cifrada 5.7b», c57, solo `dev`): base nueva cifrada y descarga completa; salir con la cola vacía borró la base, su `-wal`, su `-shm` y su llave; salir con un guardado pendiente sin conexión conservó la base y su llave y avisó «(1)»; al volver a entrar se subió una sola vez (44.20, `version` 4 → 5). Pérdida de la llave (simulada quitando su entrada de SecureStore, con un respaldo dentro de la app): al entrar mostró «Falta la llave…», no pidió token de sincronización ni subió nada, y el `.db` y el `-wal` quedaron idénticos (SHA-256); al restaurar la llave, se subió el guardado pendiente una sola vez (45.30, `version` 5 → 6). La app principal y las otras dos de prueba quedaron igual. La 5.7 sigue abierta. Sin migraciones, commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.7, error al abrir la base: sin llave guardada, la app tomaba cualquier error al abrir el archivo sin crearlo como «no existe», y SQLite da el mismo error (`unable to open database file`) cuando falta y cuando existe pero no se deja abrir. Así, un archivo con datos que no abría recibía una llave nueva. Ahora `src/core/sync/databaseFile.ts`, si el archivo no abre, busca en la carpeta de bases el archivo, su `-wal` y su `-journal`, y solo si no aparece ninguno cuenta como ausente. Si aparece alguno o la carpeta no se lista, `resolveEncryption` deja la base bloqueada: no genera llave, no toca SecureStore, conserva el archivo y la app muestra «No se pudieron abrir tus datos en este dispositivo». Con autorización del propietario se agregó `expo-file-system` 58.0.18 (`docs/dependencias.md`). Ya venía con Expo y su código nativo ya estaba en el APK. `File.exists` no servía porque responde `false` también sin permiso de lectura. Pruebas: 11 nuevas, entre ellas la regresión de que un error de acceso no genera ni reemplaza una llave (730 en total). Lint y tipos sin errores. En el HONOR, con `cifrada2` recompilada (SHA-256 `6c101542…db12`): una base nueva recibió su llave tras comprobar en la carpeta real que no existía. Con la llave quitada y el `.db` sin permisos (`chmod 000`), la app mostró el estado, no creó llave ni pidió token de sincronización, y el `.db`, el `-wal` y el `-shm` quedaron idénticos (SHA-256). Al restaurar los permisos y la llave, abrió con 17 productos y la cola vacía. Las tres decisiones de Android quedaron como propuestas en el ADR 0005. Las otras instalaciones quedaron igual. La 5.7 sigue abierta. Sin migraciones, commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.7, fallo al listar la carpeta de bases: `databaseFile.ts` lista ahora con `readDirectoryAsync` de `expo-file-system/legacy` (la misma dependencia, sin agregar otra) en lugar de `Directory.list()`. En Android, si `listFiles()` devuelve `null`, `Directory.list()` entrega una lista vacía y el archivo habría contado como ausente; `readDirectoryAsync` lanza un error. Ese fallo deja la base bloqueada sin generar ni guardar una llave, y una lectura exitosa sin archivos de esa base sí permite crearla. Pruebas: una nueva (731 en total); si el fallo se tomara como carpeta vacía, fallan dos. Lint y tipos sin errores. No se recompiló ni se instaló en el HONOR. En el ADR 0005, la tercera propuesta ahora dice: con cambios pendientes en una base en claro, avisar antes de cerrar sesión y ofrecer sincronizar, cancelar la salida o confirmar el descarte; sigue como propuesta. La 5.7 sigue abierta. Sin migraciones, commit ni push.
- 2026-12-20 · Fase 5 · Subfase 5.7, `readDirectoryAsync` en el HONOR: solo con `com.mitsu.companion.cifrada2`, recompilada desde c57 con esta versión (SHA-256 `684c6458…1df3`). Una base nueva recibió y guardó su llave después de que `readDirectoryAsync` listara la carpeta sin archivos de esa base; la descarga terminó con 17 productos y la cola vacía. Con la llave apartada, el `.db` en 000 y la carpeta `databases` en 371, Android no pudo listarla («isn't readable»). La app mostró «No se pudieron abrir tus datos en este dispositivo», no creó ni guardó llave y no pidió token de sincronización. Al restaurar los permisos (771 y 600), el `.db`, el `-wal` y el `-shm` tenían el mismo SHA-256; con la llave devuelta, la base abrió normalmente. Las otras instalaciones quedaron igual. En el ADR 0005, la propuesta «Sincronizar y salir» suma el caso de un rechazo que deja la cola vacía: mostrar el rechazo y pedir a la persona que decida antes de salir (propuesta). El cierre forzado queda como decisión aparte, sin propuesta. La 5.7 sigue abierta. Sin migraciones, commit ni push.
