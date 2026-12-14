# companion-app

Aplicación de COMPANION Mitsu: sistema de inventarios y punto de venta multi-tenant que opera sin internet. Expo, React Native y RN Web en TypeScript estricto para Android y web en la raíz, y el escritorio de Windows con Tauri 2 y Rust en `desktop/`.

Este README es el **tablero del repositorio**: fases, subfases y su estado. El objetivo es la **aplicación completa y funcional**, no un esqueleto. Se construye por fases: primero los cimientos y un módulo de referencia, después el punto de venta y todos los demás módulos.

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
- **Este repositorio es público y no tiene licencia:** todos los derechos reservados. Jamás se suben secretos, credenciales, archivos `.env` reales, `google-services.json` ni datos reales de clientes.

## Estado

| Fase | Nombre | Depende de | Estado |
|------|--------|------------|--------|
| 1 | Repositorio y cimientos | — | 🟡 En curso |
| 2 | Sistema de diseño con Tailwind | 1 | ⬜ Pendiente |
| 3 | Núcleo, login y navegación | 2 y companion-api Fase 6 | ⬜ Pendiente |
| 4 | Pantallas genéricas y `catalog` | 3 | ⬜ Pendiente |
| 5 | Operación sin conexión | 4 y companion-api Fase 8 | ⬜ Pendiente |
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
- **Estilos con Tailwind CSS** (decisión del propietario del 2026-12-13). En React Native y RN Web se usa a través de NativeWind, que aplica las mismas clases en Android y en web. La versión se fija en el plan técnico, verificando que sea compatible con la de Expo.
- **Plataformas:** Android, web y Windows (Tauri). iOS queda fuera por ahora.
- **Nombre de paquete de Android:** `com.mitsu.companion`. Cada entorno agrega su sufijo para poder tener ambos instalados: `com.mitsu.companion.dev` y `com.mitsu.companion.test`.
- **Los módulos configuran, no dibujan.** Una lista de productos es `ResourceListScreen` con una configuración de columnas, no una pantalla nueva. Ningún módulo define su propio botón, input, tabla o modal: todo sale de `src/ui`.
- Un solo tema: los colores, espaciados y tipografías se definen una vez, en la configuración de Tailwind. **Las clases de Tailwind se escriben solo dentro de `src/ui`.** Los módulos no llevan clases ni valores sueltos.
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
│   ├── core/                # api, auth, permissions (useCan, <Can>), sync (PowerSync), i18n, theme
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
| Paquete de Android | `com.mitsu.companion.dev` | `com.mitsu.companion.test` |

- El entorno y la URL de la API se toman de variables `EXPO_PUBLIC_*`.
- En escritorio, cada entorno usa un identificador de aplicación y un archivo SQLite distintos, para tener ambos instalados sin mezclar datos.

## Fases y subfases

### Fase 1: Repositorio y cimientos

**Estado:** 🟡 En curso

**Objetivo:** que el repositorio exista en GitHub con sus reglas, herramientas de calidad y CI.

- [x] **1.1 Repositorio local.** `git init` con la rama `main` y primer commit con el propietario como único autor (2026-12-13).
- [x] **1.2 Publicarlo en GitHub.** Repositorio **público**, sin licencia (2026-12-13).
- [ ] **1.3 Proyecto Expo.** Expo con Expo Router, TypeScript estricto y react-native-web, con versiones fijadas y el gestor de paquetes aprobado en el plan técnico de companion-api.
- [ ] **1.4 Archivos base.** Hecho: `CLAUDE.md` con las reglas de código y de commits, `.gitignore` y `.editorconfig`. Falta: `.env.dev.example` y `.env.test.example` sin secretos reales, y la sección de cómo levantarlo en este README.
- [ ] **1.5 Calidad.** ESLint, Prettier, verificación de tipos y una prueba de humo.
- [ ] **1.6 Hooks con husky.** Lint y tipos antes de cada commit.
- [ ] **1.7 CI.** Workflow de GitHub Actions que corre lint, tipos y pruebas.
- [ ] **1.8 Proteger la rama `main`.**

**Criterio de cierre:** el repositorio existe en GitHub, todos sus commits tienen como único autor al propietario y el CI corre en verde.

### Fase 2: Sistema de diseño con Tailwind

**Estado:** ⬜ Pendiente

**Objetivo:** un solo sistema de componentes y un solo tema, del que saldrá toda la interfaz.

- [ ] **2.1 Tailwind.** Instalar y configurar Tailwind con NativeWind, con la versión del plan técnico. Comprobar que la misma clase se ve igual en Android y en web.
- [ ] **2.2 Tema.** Colores, espaciados y tipografías definidos una sola vez en `tailwind.config.js`.
- [ ] **2.3 Diseño adaptable.** Dos puntos de quiebre, compacto y expandido.
- [ ] **2.4 Componentes de `src/ui`.** `Button`, `TextField`, `Select`, `DataTable`, `Modal`, el diálogo genérico de confirmación y los demás que pidan las pantallas genéricas.
- [ ] **2.5 Textos.** `src/core/i18n` con todos los textos en español en un solo archivo.
- [ ] **2.6 Reglas de importaciones y de estilos.** Reglas de ESLint que impiden que `src/modules` importe primitivas de `react-native` o escriba clases de Tailwind.
- [ ] **2.7 Variables de entorno.** Entorno y URL de la API por `EXPO_PUBLIC_*`.
- [ ] **2.8 Rutas delgadas.** `app/` solo reexporta pantallas.
- [ ] **2.9 Pruebas** de cada componente de `src/ui`.

**Criterio de cierre:** la app abre en web y en Android mostrando los componentes base; lint, tipos y pruebas en verde; la regla de ESLint falla ante una importación prohibida de prueba.

### Fase 3: Núcleo, login y navegación

**Estado:** ⬜ Pendiente

**Objetivo:** iniciar sesión con Google y navegar según los permisos que entrega Mitsu.

- [ ] **3.1 Tipos del contrato.** Generados desde el OpenAPI de companion-api con openapi-typescript, con un comando documentado.
- [ ] **3.2 Cliente de la API.** `src/core/api`, tipado y con TanStack Query.
- [ ] **3.3 Login con Google.** `src/core/auth`: inicio de sesión contra el emulador de Firebase, intercambio en `/auth/exchange` y manejo del token de Mitsu, según el ADR de login por plataforma de companion-api. En Android requiere una build de desarrollo: no funciona en Expo Go.
- [ ] **3.4 Permisos.** `useCan` y `<Can>` en `src/core/permissions`.
- [ ] **3.5 Navegación protegida y menú.** El menú se genera de las configuraciones de módulo y se filtra con `useCan`.
- [ ] **3.6 Huella de la app de Android.** Obtener la huella SHA-1 de la build y entregársela al propietario para que la agregue en Firebase (pregunta 1).
- [ ] **3.7 Pruebas** de autenticación y permisos.

**Criterio de cierre:** login con Google contra el emulador y menú filtrado por permisos, contra companion-api en `dev`.

### Fase 4: Pantallas genéricas y `catalog`

**Estado:** ⬜ Pendiente

**Objetivo:** administrar productos solo con piezas genéricas. Es la plantilla que copiarán los demás módulos.

- [ ] **4.1 `ResourceListScreen`.** Lista con columnas, filtros, búsqueda y acciones por permiso, a partir de una configuración. Muestra solo lo activo.
- [ ] **4.2 `ResourceFormScreen`.** Formulario a partir de una configuración de campos, con react-hook-form y zod.
- [ ] **4.3 `ResourceDetailScreen`.**
- [ ] **4.4 Módulo `catalog`.** `src/modules/catalog` solo con configuración de campos, columnas, filtros y permisos. Categorías, impuestos, productos y variantes, sin componentes propios.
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

- [ ] **9.1 Negocio y sucursales.** Datos del negocio, sucursales y propiedades configurables.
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
- [ ] **10.5 Carga masiva** desde un archivo, con el resultado fila por fila.
- [ ] **10.6 Imagen del producto.**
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

1. **Registro de la app de Android en Firebase (Fase 3).** El propietario la registra en el proyecto de Firebase de companero-rol con el paquete `com.mitsu.companion.test`. La huella SHA-1 se agrega después, cuando exista la build (subfase 3.6). `dev` usa el emulador y no depende de esto.
2. **Compatibilidad de Tailwind (subfase 2.1).** Hay que confirmar en el plan técnico qué versión de NativeWind funciona con la versión de Expo elegida, antes de instalarla.

Resueltas el 2026-12-13: solo Android por ahora; Firebase compartido con companero-rol; repositorio público y sin licencia; **la app se construye completa**, con punto de venta y todos los módulos; estilos con Tailwind.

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

- 2026-12-13 · Preparación · Se creó este tablero con 7 fases y sus subfases.
- 2026-12-13 · Fase 1 · Decisiones del propietario: solo Android, Firebase compartido con companero-rol, sin licencia, commits con el formato `ADD:`, `MOD:`, `FIX:`, `UPD:`, `DOC:`, y la cuenta de WhatsApp se configura desde la app. Se inició el repositorio local con su primer commit.
- 2026-12-13 · Fase 1 · El propietario decidió que la app se construye **completa y funcional**, no como esqueleto, y que los estilos van con Tailwind. El tablero pasó a 18 fases: se agregaron el punto de venta, la administración del negocio y las pantallas de todos los módulos. Se fijó el nombre de paquete de Android, `com.mitsu.companion`. Se publicó el repositorio en GitHub.
