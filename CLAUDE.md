# Reglas para cualquier IA que trabaje en companion-app

Antes de tocar nada lee [README.md](README.md): es el tablero con las fases, las subfases y qué sigue.

## Commits y autoría

- **Ningún commit puede tener como autor ni como coautor a una IA.** Nada de `Co-authored-by`, `Generated-by`, "Generated with ..." ni firmas automáticas, en commits, pull requests o archivos. Si tu herramienta la agrega por defecto, quítala.
- Nunca modifiques `user.name`, `user.email`, claves, firmas, credenciales ni tokens.
- No hagas commit, push, merge, rebase, tags ni pull requests sin instrucción explícita del propietario.
- Mensaje con el formato `TIPO: descripción en español`, con `ADD:`, `MOD:`, `FIX:`, `UPD:` o `DOC:`. El detalle está en el README. No se usa Conventional Commits.
- Commits pequeños y atómicos. Nunca `push --force` sin autorización.
- El repositorio es público: jamás subas secretos, credenciales, archivos `.env` reales ni datos reales de clientes.

## Reglas de código

1. **Reutilizar antes de crear.** Antes de escribir un componente, función o estilo, busca si ya existe uno genérico y extiéndelo o configúralo.
2. **Cero componentes personalizados por módulo.** Los módulos declaran configuración (campos, columnas, permisos, filtros) y se apoyan en `src/ui` y `src/resources`. Una pieza propia de un módulo solo se permite si no puede expresarse configurando una genérica, y se justifica en el mensaje del commit.
3. **Regla de tres.** Si un fragmento se repite una tercera vez, se extrae a la capa compartida.
4. **Código limpio.** Funciones cortas con una sola responsabilidad, nombres que dicen lo que hacen, sin números mágicos ni código muerto. Los comentarios explican el porqué.
5. **Tipos estrictos.** `strict` en TypeScript y clippy sin advertencias en Rust.
6. **Sin sobreingeniería.** No se agregan capas, patrones ni abstracciones que hoy nadie use.
7. **Seguridad por defecto.** La app nunca decide a qué negocio (tenant) pertenece un dato: eso lo fija la API con el token. Los secretos van en variables de entorno y el repositorio trae sus `.env.*.example`.
8. **Pruebas.** Cada componente de `src/ui` y cada pantalla genérica lleva pruebas. Cada módulo lleva pruebas de permisos.
9. **Formato automático.** ESLint y Prettier en TypeScript, rustfmt y clippy en Rust. El CI falla si algo no pasa.

Además:

- No se agrega una dependencia sin decir por qué se necesita, y las versiones se fijan. Cada una lleva su fila en [docs/dependencias.md](docs/dependencias.md). El gestor de paquetes es npm.
- **Estilos con Tailwind CSS**, a través de NativeWind. Hay dos temas, oscuro (el de fábrica) y claro; sus colores se definen una sola vez en `src/ui/theme/palette.json` y Tailwind los toma de ahí. No se usan variantes `dark:`: la misma clase sirve en los dos temas. Las clases de Tailwind se escriben solo dentro de `src/ui`.
- **Ningún token se guarda en `localStorage` ni en `sessionStorage`.** En el navegador la sesión viaja en una cookie `HttpOnly` que pone la API; en Android, el token de renovación va en `expo-secure-store`. Lo único que la web recuerda en `localStorage` son preferencias de interfaz (el tema y la forma de vender), nunca credenciales ni tokens.
- La app solo muestra imágenes que entrega la API: se arman con `useMediaUrl()` de `src/core/media`, nunca con una dirección de otro sitio.
- `src/modules` no importa primitivas de `react-native` ni escribe clases de Tailwind: todo sale de `src/ui`.
- Los teléfonos y correos de personas no se guardan en el dispositivo: se piden a la API, con conexión y con permiso.
- El objetivo es la aplicación completa y funcional, no un esqueleto.
- Nadie escribe a mano un tipo que ya exista en el contrato OpenAPI de companion-api.
- Las pantallas nunca asumen que hay internet: leen de SQLite local y escriben a la cola de sincronización.
- La app muestra solo lo activo y nunca ofrece borrar: inactiva.
- Las tablas locales conservan los nombres en español de la base. El resto del código va en inglés. README, documentación y comentarios en español.
- Plataformas: Android, web y Windows (Tauri). iOS queda fuera por ahora.
- El paquete de Android es uno solo para todos los entornos: `com.mitsu.companion`. El entorno lo deciden las variables `EXPO_PUBLIC_*`.
## Lo que no se debe hacer

- No poner lógica de negocio en Rust.
- No subir `google-services.json` ni ningún archivo de credenciales.
- No agregar facturación electrónica ni CFDI.
- No crear scripts ni infraestructura de despliegue.
- No reportar éxito sin haber corrido las pruebas.
