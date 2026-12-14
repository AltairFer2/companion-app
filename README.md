# companion-app

Aplicación de COMPANION Mitsu: sistema de inventarios y punto de venta multi-tenant que opera sin internet. Expo, React Native y RN Web en TypeScript estricto para Android y web en la raíz, y el escritorio de Windows con Tauri 2 y Rust en `desktop/`.

Este README es el **tablero del repositorio**: fases, subfases y su estado. El alcance actual es el **esqueleto**, no el producto completo.

> Las instrucciones para levantar el proyecto en menos de cinco comandos se agregan en la subfase 1.4, cuando exista algo que levantar.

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
- **Este repositorio es público y no tiene licencia:** todos los derechos reservados. Jamás se suben secretos, credenciales, archivos `.env` reales ni datos reales de clientes.

## Estado

| Fase | Nombre | Depende de | Estado |
|------|--------|------------|--------|
| 1 | Repositorio y cimientos | — | 🟡 En curso |
| 2 | Sistema de diseño | 1 | ⬜ Pendiente |
| 3 | Núcleo, login y navegación | 2 y companion-api Fase 6 | ⬜ Pendiente |
| 4 | Pantallas genéricas y `catalog` | 3 | ⬜ Pendiente |
| 5 | Operación sin conexión | 4 y companion-api Fase 8 | ⬜ Pendiente |
| 6 | Cuenta de WhatsApp | 4 y companion-api Fase 9 | ⬜ Pendiente |
| 7 | Escritorio con Tauri 2 | 5 | ⬜ Pendiente |
| 8 | Cierre y verificación | 1 a 7 | ⬜ Pendiente |

## Decisiones fijas de este repositorio

- Expo con Expo Router, TypeScript estricto, react-native-web, TanStack Query, react-hook-form con zod, el SDK de PowerSync para React Native y el cliente tipado generado desde el OpenAPI de companion-api.
- **Plataformas:** Android, web y Windows (Tauri). iOS queda fuera por ahora.
- **Los módulos configuran, no dibujan.** Una lista de productos es `ResourceListScreen` con una configuración de columnas, no una pantalla nueva. Ningún módulo define su propio botón, input, tabla o modal: todo sale de `src/ui`.
- Un solo tema con tokens de color, espaciado y tipografía. Prohibidos los valores sueltos dentro de los módulos.
- Los mismos componentes sirven para teléfono y escritorio, con dos puntos de quiebre: compacto y expandido. La única pantalla grande a medida es la del punto de venta, y se arma solo con componentes de `src/ui`.
- El menú se genera de las configuraciones de módulo y se filtra por permisos. Un botón sin permiso no se muestra.
- **La app muestra solo lo activo.** Nada se borra: "eliminar" en la interfaz inactiva el registro.
- Las claves de permisos vienen de la API en español, por ejemplo `catalogo.producto.inactivar`.
- Textos en español en un solo archivo de i18n, listo para agregar otros idiomas.
- Las lecturas salen de SQLite local vía PowerSync y las escrituras entran a su cola. Las pantallas nunca asumen que hay internet.
- Las tablas locales conservan los nombres en español de la base de companion-api (`ope_producto`, `id_producto_pk`). El resto del código va en inglés.
- Nadie escribe a mano un tipo que ya exista en el contrato OpenAPI.
- El escritorio no duplica lógica de negocio ni interfaz: `desktop/` solo aporta lo que la web no puede hacer.
- La interfaz debe poder ofrecer una experiencia simple (al estilo de Treinta) y otra de mostrador (al estilo de Aronium) sobre los mismos datos y permisos. Es una guía de diseño: no se construyen dos aplicaciones.
- README, documentación y comentarios en español.

Estructura objetivo:

```
companion-app/
├── app/                     # rutas de Expo Router: archivos delgados que solo reexportan pantallas
├── src/
│   ├── ui/                  # sistema de diseño único: Button, TextField, Select, DataTable, Modal...
│   ├── resources/           # ResourceListScreen, ResourceFormScreen, ResourceDetailScreen
│   ├── core/                # api, auth, permissions (useCan, <Can>), sync (PowerSync), i18n, theme
│   └── modules/<modulo>/    # configuración del recurso: campos, columnas, filtros, permisos
├── desktop/
│   ├── src-tauri/
│   │   ├── src/             # lib.rs, printing.rs, cash_drawer.rs, backup.rs, auth_callback.rs
│   │   └── tauri.conf.json  # la build web de la raíz es su frontend
│   └── scripts/             # compila la web y la copia al shell
└── package.json
```

## Entornos

| Recurso | dev | test |
|---------|-----|------|
| API | companion-api en `dev` | companion-api en `test` |
| Firebase Auth | Emulador local | El proyecto de Firebase que el propietario ya usa en otro de sus proyectos (companero-rol) |
| SQLite local | `companion_dev.db` | `companion_test.db` |

- El entorno y la URL de la API se toman de variables `EXPO_PUBLIC_*`.
- En escritorio, cada entorno usa un identificador de aplicación y un archivo SQLite distintos, para tener ambos instalados sin mezclar datos.

## Fases y subfases

### Fase 1: Repositorio y cimientos

**Estado:** 🟡 En curso

**Objetivo:** que el repositorio exista en GitHub con sus reglas, herramientas de calidad y CI.

- [x] **1.1 Repositorio local.** `git init` con la rama `main` y primer commit con el propietario como único autor (2026-12-13).
- [ ] **1.2 Publicarlo en GitHub.** `gh repo create` como repositorio **público**, sin licencia.
- [ ] **1.3 Proyecto Expo.** Expo con Expo Router, TypeScript estricto y react-native-web, con versiones fijadas y el gestor de paquetes aprobado en el plan técnico de companion-api.
- [ ] **1.4 Archivos base.** Hecho: `CLAUDE.md` con las reglas de código y de commits, `.gitignore` y `.editorconfig`. Falta: `.env.dev.example` y `.env.test.example` sin secretos reales, y la sección de cómo levantarlo en este README.
- [ ] **1.5 Calidad.** ESLint, Prettier, verificación de tipos y una prueba de humo.
- [ ] **1.6 Hooks con husky.** Lint y tipos antes de cada commit.
- [ ] **1.7 CI.** Workflow de GitHub Actions que corre lint, tipos y pruebas.
- [ ] **1.8 Proteger la rama `main`.**

**Criterio de cierre:** el repositorio existe en GitHub, todos sus commits tienen como único autor al propietario y el CI corre en verde.

### Fase 2: Sistema de diseño

**Estado:** ⬜ Pendiente

**Objetivo:** un solo sistema de componentes y un solo tema, del que saldrá toda la interfaz.

- [ ] **2.1 Tema.** Tokens de color, espaciado y tipografía en `src/core/theme`.
- [ ] **2.2 Diseño adaptable.** Dos puntos de quiebre, compacto y expandido.
- [ ] **2.3 Componentes de `src/ui`.** `Button`, `TextField`, `Select`, `DataTable`, `Modal`, el diálogo genérico de confirmación y los demás que pidan las pantallas genéricas.
- [ ] **2.4 Textos.** `src/core/i18n` con todos los textos en español en un solo archivo.
- [ ] **2.5 Regla de importaciones.** Regla de ESLint `no-restricted-imports` que impide que `src/modules` importe primitivas de `react-native` directamente.
- [ ] **2.6 Variables de entorno.** Entorno y URL de la API por `EXPO_PUBLIC_*`.
- [ ] **2.7 Rutas delgadas.** `app/` solo reexporta pantallas.
- [ ] **2.8 Pruebas** de cada componente de `src/ui`.

**Criterio de cierre:** la app abre en web y en Android mostrando los componentes base; lint, tipos y pruebas en verde; la regla de ESLint falla ante una importación prohibida de prueba.

### Fase 3: Núcleo, login y navegación

**Estado:** ⬜ Pendiente

**Objetivo:** iniciar sesión con Google y navegar según los permisos que entrega Mitsu.

- [ ] **3.1 Tipos del contrato.** Generados desde el OpenAPI de companion-api con openapi-typescript, con un comando documentado.
- [ ] **3.2 Cliente de la API.** `src/core/api`, tipado y con TanStack Query.
- [ ] **3.3 Login con Google.** `src/core/auth`: inicio de sesión contra el emulador de Firebase, intercambio en `/auth/exchange` y manejo del token de Mitsu, según el ADR de login por plataforma de companion-api. En Android requiere una build de desarrollo: no funciona en Expo Go.
- [ ] **3.4 Permisos.** `useCan` y `<Can>` en `src/core/permissions`.
- [ ] **3.5 Navegación protegida y menú.** El menú se genera de las configuraciones de módulo y se filtra con `useCan`.
- [ ] **3.6 Pruebas** de autenticación y permisos.

**Criterio de cierre:** login con Google contra el emulador y menú filtrado por permisos, contra companion-api en `dev`.

### Fase 4: Pantallas genéricas y `catalog`

**Estado:** ⬜ Pendiente

**Objetivo:** administrar productos solo con piezas genéricas. Es la plantilla que copiarán los demás módulos.

- [ ] **4.1 `ResourceListScreen`.** Lista con columnas, filtros, búsqueda y acciones por permiso, a partir de una configuración. Muestra solo lo activo.
- [ ] **4.2 `ResourceFormScreen`.** Formulario a partir de una configuración de campos, con react-hook-form y zod.
- [ ] **4.3 `ResourceDetailScreen`.**
- [ ] **4.4 Módulo `catalog`.** `src/modules/catalog` solo con configuración de campos, columnas, filtros y permisos. Lista y formulario de productos sin componentes propios.
- [ ] **4.5 Pruebas** de las pantallas genéricas y de permisos.

**Criterio de cierre:** lista y formulario de productos funcionando contra la API en `dev`, hechos solo con `src/ui` y `src/resources`.

### Fase 5: Operación sin conexión

**Estado:** ⬜ Pendiente

**Objetivo:** que la app lea de SQLite local, encole sus escrituras y nunca asuma que hay internet.

- [ ] **5.1 Leer la documentación oficial de PowerSync.** SDK para React Native y su soporte para web. No se inventa su contrato.
- [ ] **5.2 Integración de PowerSync.** `src/core/sync` con el esquema local, SQLite por entorno (`companion_dev.db` y `companion_test.db`) y un conector que obtiene el token en `/sync/token` y sube la cola a `/sync/upload`.
- [ ] **5.3 Datos locales en `catalog`.** Las lecturas salen de SQLite local y las escrituras entran a la cola.
- [ ] **5.4 Aviso de conexión perdida.** `core/sync` detecta la pérdida de conexión y la app muestra, con el diálogo genérico de `src/ui`, un aviso que el usuario confirma: no tiene conexión, puede seguir trabajando y sus cambios se sincronizarán al reconectar.
- [ ] **5.5 Aviso de cambio descartado.** Cuando el servidor descarta un cambio por conflicto de versión.
- [ ] **5.6 Permisos sin conexión.** El resumen de permisos se guarda cifrado en el dispositivo, sin ventana de gracia ni fecha de vencimiento.
- [ ] **5.7 Cifrado local en Android.** Evaluar cómo cifrar el SQLite y documentarlo en el ADR de cifrado local de companion-api.
- [ ] **5.8 Prueba de extremo a extremo.** Editar un producto sin conexión, reconectar y verlo en el servidor, sin duplicar operaciones.
- [ ] **5.9 Documentar qué funcionó** en Android y en web, en `companion-api/docs`.

**Criterio de cierre:** la prueba de extremo a extremo pasa y el aviso de conexión perdida aparece y se confirma.

### Fase 6: Cuenta de WhatsApp

**Estado:** ⬜ Pendiente

**Objetivo:** que cada negocio configure desde la app la cuenta personal de WhatsApp con la que envía sus tickets. Decisión del propietario del 2026-12-13.

- [ ] **6.1 Pantalla de configuración.** Vincular la cuenta, ver su estado (sin vincular, esperando código, vinculada, desconectada) y desvincularla, con los endpoints que publique la Fase 9 de companion-api. Solo con componentes de `src/ui`.
- [ ] **6.2 Permiso.** La pantalla solo aparece con `mensajeria.cuenta_whatsapp.configurar`.
- [ ] **6.3 Pruebas** de la pantalla y del permiso.

**Criterio de cierre:** desde la app se vincula una cuenta contra companion-api en `dev` y su estado se refleja en pantalla.

### Fase 7: Escritorio con Tauri 2

**Estado:** ⬜ Pendiente

**Objetivo:** un shell que carga la build web y aporta solo lo que la web no puede hacer. Sin lógica de negocio en Rust.

- [ ] **7.1 Requisitos del equipo.** Rust, MSVC Build Tools y WebView2.
- [ ] **7.2 Shell de Tauri.** `tauri.conf.json` con la build web de la raíz como frontend, `lib.rs` con el registro de plugins y comandos, y `scripts/` que compila la web y la copia al shell.
- [ ] **7.3 Entornos.** Identificador de aplicación y archivo SQLite distintos por entorno.
- [ ] **7.4 Impresión.** `print_ticket` en impresora térmica (ESC/POS), con errores tipados. Si no hay impresora, devuelve un error que la interfaz pueda mostrar.
- [ ] **7.5 Cajón.** `open_cash_drawer`.
- [ ] **7.6 Respaldo.** Exporta el SQLite local a un archivo cifrado en la carpeta que elija el usuario. No es el respaldo principal, que es el de PostgreSQL.
- [ ] **7.7 Retorno del login.** `auth_callback.rs` recibe el retorno de Google por enlace profundo, abriendo el navegador del sistema. Sin webview embebido.
- [ ] **7.8 Puente único** en el frontend para llamar a los comandos.
- [ ] **7.9 PowerSync en Tauri.** Probar el SDK (en alfa) y documentar qué funciona y qué no en un ADR dentro de `companion-api/docs`. Completar el ADR de cifrado local con la parte de Tauri.
- [ ] **7.10 Pruebas** de los comandos con una impresora simulada; rustfmt y clippy sin advertencias.
- [ ] **7.11 Instalador.** Workflow de GitHub Actions que genera el instalador de Windows y lo publica como artefacto.

**Criterio de cierre:** la app de escritorio abre la build web, los comandos de impresión, cajón y respaldo pasan sus pruebas con la impresora simulada, y el CI publica el instalador.

### Fase 8: Cierre y verificación

**Estado:** ⬜ Pendiente

**Objetivo:** comprobar, ejecutando, que cada criterio de aceptación de este repositorio se cumple.

- [ ] **8.1 Ejecutar cada criterio de aceptación** de la tabla siguiente.
- [ ] **8.2 CI en verde.**
- [ ] **8.3 README al día.** Las instrucciones para levantarlo corresponden al estado real.
- [ ] **8.4 Informe final** con resultados reales, riesgos y pendientes.

**Criterio de cierre:** todos los criterios marcados con evidencia, o reportados como no cumplidos con su error real.

## Criterios de aceptación

| # | Criterio | Fase | Cumplido |
|---|----------|------|----------|
| 1 | Los tipos TypeScript se generan del esquema OpenAPI de companion-api | 3 | ⬜ |
| 2 | Login con Google contra el emulador y navegación por permisos | 3 | ⬜ |
| 3 | Lista y formulario de productos hechos solo con `src/ui` y `src/resources` | 4 | ⬜ |
| 4 | Una regla de ESLint impide que `src/modules` importe primitivas de `react-native` | 2 | ⬜ |
| 5 | Al perder la conexión la app muestra un aviso que el usuario confirma y, al reconectar, sincroniza sin duplicar operaciones | 5 | ⬜ |
| 6 | La cuenta de WhatsApp del negocio se vincula desde la app | 6 | ⬜ |
| 7 | `desktop/` compila un instalador de Windows y sus comandos de impresión, cajón y respaldo funcionan con una impresora simulada | 7 | ⬜ |
| 8 | CI en verde y el README explica cómo levantarlo | 8 | ⬜ |

## Preguntas abiertas

1. **Registro de la app de Android en Firebase (Fase 3).** `test` usa el mismo proyecto de Firebase que companero-rol. Para el login con Google, el propietario debe registrar en ese proyecto la aplicación de Android de Companion (nombre de paquete y huella SHA-1). `dev` usa el emulador y no depende de esto.
2. **Pantalla de venta.** companion-api tendrá la venta mínima (su Fase 7), pero este esqueleto no incluye la pantalla del punto de venta. ¿Se agrega una fase para ella o se deja para después del esqueleto?

Resueltas el 2026-12-13: solo Android por ahora; Firebase compartido con companero-rol; repositorio público y sin licencia.

## Lo que no se debe hacer

- No crear componentes propios dentro de un módulo.
- No escribir a mano tipos que ya existan en el contrato OpenAPI.
- No poner lógica de negocio en Rust.
- No ofrecer borrar registros: solo inactivar.
- No agregar una dependencia sin decir por qué se necesita.
- No reportar éxito sin haber corrido las pruebas. Si algo falla, se reporta con el error real.
- No agregar facturación electrónica ni CFDI.
- No crear scripts ni infraestructura de despliegue.
- No poner a ninguna IA como autora o coautora de un commit.

## Bitácora

Una línea por sesión de trabajo: fecha, fase y qué cambió.

- 2026-12-13 · Preparación · Se creó este tablero con 7 fases y sus subfases.
- 2026-12-13 · Fase 1 · Decisiones del propietario: solo Android, Firebase compartido con companero-rol, sin licencia, commits con el formato `ADD:`, `MOD:`, `FIX:`, `UPD:`, `DOC:`, y la cuenta de WhatsApp se configura desde la app (nueva Fase 6; el tablero pasó a 8 fases). Se inició el repositorio local con su primer commit; falta publicarlo en GitHub.
