# src/modules

Aquí vive cada módulo de negocio (`catalog`, `inventory`, `sales`...), uno por carpeta. Hoy está vacío: el primero llega en la Fase 4.

Un módulo **configura, no dibuja**. Declara campos, columnas, filtros y permisos, y se apoya en `src/ui` y `src/resources`. ESLint lo hace cumplir en esta carpeta:

- No se puede importar `react-native`, `react-native-web` ni `nativewind`: los componentes salen de `@/ui`.
- No se puede usar el atributo `className`: las clases de Tailwind se escriben solo dentro de `src/ui`.

La prueba `tests/lint-rules.test.ts` comprueba que esas reglas siguen activas.
