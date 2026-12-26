# UX-01 · Experiencia intuitiva según el giro y la complejidad del negocio

**Estado:** principio confirmado por el propietario el 2026-12-22. Se aplica poco a poco, en la fase de cada pantalla. No hay una adaptación integral implementada.

**Dónde se trabaja:** companion-app, fases 6, 9, 10, 11, 12, 15 y 17. companion-api aporta los datos y las sugerencias. Este documento es la única especificación; los dos README enlazan aquí.

## Principio confirmado

Una misma aplicación sirve desde quien vende antojitos en su casa hasta una zapatería o una ferretería grande. Se usa sin conocer la estructura interna del sistema ni vocabulario administrativo.

1. El giro registrado da una configuración inicial útil: valores, categorías y ayudas.
2. El giro orienta, no limita. El propietario ajusta la configuración, y los negocios mixtos o de un giro no listado tienen una opción genérica útil.
3. Las tareas frecuentes quedan a la vista y lo avanzado, disponible cuando haga falta.
4. Lenguaje cotidiano y preciso: «Gastos», «Cambiar producto», «Te deben».
5. Las ayudas evitan errores y conservan lo capturado. No ocultan lo necesario para decidir ni deciden por el propietario.
6. Primero el móvil, sin sacrificar el mostrador ni el escritorio.
7. Lo sencillo no elimina permisos, validaciones, identificación de variantes, impuestos ni historial. Una preferencia de pantalla no concede permisos.
8. Cambiar de giro o de presentación no borra datos, no reclasifica productos ni reemplaza lo que el propietario ajustó.
9. No hay pantallas ni aplicaciones separadas por giro: las diferencias salen de configuración y componentes compartidos.

## Lo que ya existe

- El registro pide giro y zona horaria, y el negocio los conserva.
- La API prepara categorías y marcas sugeridas por giro, y sugiere categoría, marca, presentaciones y posible servicio al capturar un producto.
- Las pantallas genéricas se configuran, y el menú se filtra por permisos, no por giro.

## Aplicación por fase

| Fase | Qué se aplica | Depende de | Límite |
|------|---------------|------------|--------|
| 6.3 Pantalla de venta (hecha; distribución de escritorio aceptada por el propietario el 2026-12-23; en tableta Android se usó en las pruebas de la 6.9, el 2026-12-25 y 26; teléfono sin revisar) | La venta se prepara en Productos: un solo catálogo visual con el carrito, la presentación, las cantidades, el cliente opcional y los totales claros (decisión del propietario del 2026-12-23) | — | Los perfiles de presentación por giro quedan para la configuración de la Fase 9 |
| 6.4 Lector (hecha el 2026-12-23; cámara comprobada en una tableta Android, la última vez el 2026-12-26; teléfono, lector físico y códigos QR sin comprobar) | Leer un código agrega la presentación al carrito sin salir de Productos: con la cámara del teléfono o la tableta, o con un lector conectado como teclado en web y escritorio | — | El código es el SKU exacto; varios códigos por presentación quedan para la 10.1 |
| 6.5 Cobro (hecha el 2026-12-23; comprobada con pruebas automáticas, en Chrome contra `dev` y, el 2026-12-24, en una tableta Android) | Flujo corto: un toque cobra el total con la primera forma de pago, con importes rápidos de efectivo y pago dividido cuando hace falta. Las ayudas según los productos y medios de pago de cada giro no están hechas | — (las formas de pago iniciales las resolvió companion-api el 2026-12-23) | Las reglas monetarias no cambian por giro; la venta a crédito y la venta sin conexión no entran |
| 6.6 Venta sin conexión (hecha el 2026-12-24; comprobada con pruebas automáticas, en Chrome contra `dev` y, el 2026-12-24, en una tableta Android) | Cobrar no depende de la conexión: la venta se guarda en el dispositivo y sube sola, el resultado sale de inmediato con el folio pendiente, y el descuento del cliente VIP se calcula con lo que el dispositivo ya tiene. Lo que el servidor no registra queda a la vista en «Ventas por atender», y salir con pendientes pregunta antes | — (companion-api publicó el 2026-12-24 que la venta que sube por sincronización respeta el precio cobrado) | Igual para todos los giros. Preparar el dispositivo sigue pidiendo conexión; del cliente solo se guardan en el dispositivo el nombre, si es VIP y su porcentaje, sin teléfonos ni correos |
| 6.7 Historial y cancelación (hecha el 2026-12-24; comprobada con pruebas automáticas, en Chrome contra `dev` y, el 2026-12-25, en una tableta Android) | Lo vendido se consulta sin depender de la conexión: «Ventas» lista las más recientes primero, con búsqueda por folio y filtro por estado, y el detalle muestra el desglose, las partidas y los pagos. Lo cobrado que todavía no sube se ve como «Folio pendiente» y «Por subir». Cancelar pide permiso, motivo y conexión, y dice por qué cuando no se puede | 6.5 y 6.6 | Igual para todos los giros. Sin filtro por fecha y sin vendedor, dispositivo ni sucursal; devoluciones, crédito, reimpresión y reportes van en otras fases |
| 6.8 Modo simple (hecha el 2026-12-25; comprobada con pruebas automáticas, en Chrome contra `dev` a 390 px y a 1440 px y, el 2026-12-25, en una tableta Android) | Vender en pocos toques sin otra pantalla: «Venta rápida» es la misma pantalla de Productos con atajos. «Cobrar» va también en la barra del carrito, el resultado se cierra solo con un aviso breve cuando no hay cambio ni crédito, el cliente espera tras «Agregar cliente», cada mosaico cuenta lo que lleva en el carrito y la app abre directo en Productos. Una venta de un producto en efectivo exacto son tres toques | 6.5, 6.6 y 6.10 | Igual para todos los giros. Es una preferencia del equipo, que cada quien elige en su Perfil; de fábrica sigue «Venta completa». Mismos datos, cobro y permisos. La venta por monto libre y el cobro sin confirmación no entran |
| 6.10 Cobro a crédito (hecha el 2026-12-25; comprobada con pruebas automáticas, en Chrome contra `dev` y, el 2026-12-25, en una tableta Android) | Fiar desde el mismo cobro, sin otra pantalla: el crédito es una forma de pago más, al final de la lista, y antes de cobrar se ve lo que el cliente debe, lo que le queda, el interés y cuándo paga. Lo que impide fiar se dice con su motivo, y quien puede configurar el crédito lo activa o lo ajusta ahí mismo, sin perder el carrito ni los pagos | 6.5, 6.6 y los ajustes de companion-api del 2026-12-25 | Igual para todos los giros. Pide conexión, cliente elegido y el permiso de consultar créditos; un solo pago a crédito por venta y sin cambio. La venta a crédito sin conexión, los abonos ligados a la caja y el estado de cuenta quedan para la 15.4 |
| 9.1 Negocio y propiedades | Dónde el propietario elige y ajusta su experiencia | Servicios de organización que la API ya tiene | Sin fase nueva en la API |
| 10 Catálogo completo | Unidades, tallas, colores, códigos y presentaciones, con sugerencias por giro | API Fase 10 | Sin campos especiales por giro duplicados |
| 11 Inventario | Existencias por la variante y la unidad que usa el negocio | API Fase 11 | — |
| 12.3 Devoluciones | [DEV-01](https://github.com/AltairFer2/companion-api/blob/main/docs/requisitos/dev-01-devoluciones-y-cambios.md) | Las de DEV-01 | — |
| 15 Empleados y finanzas | Captura sencilla de comisiones, [SUE-01](https://github.com/AltairFer2/companion-api/blob/main/docs/requisitos/sue-01-sueldos.md) y [GAS-01](https://github.com/AltairFer2/companion-api/blob/main/docs/requisitos/gas-01-gastos-personales-y-negocio.md) | API Fase 15 | Lo personal, separado del negocio |
| 17 Reportes | Consultas con palabras del negocio | API Fase 17 | — |

UX-01 no bloquea ninguna fase. Si algo exige trabajo de otra, se anota el cambio mínimo y su lugar, sin detener la que está en curso.

## Ejemplos orientativos

No autorizan funciones fuera del roadmap ni suponen que todos los negocios de un giro trabajen igual.

| Negocio | Prioridades posibles |
|---------|----------------------|
| Venta de antojitos en casa | Registrar lo vendido, su cantidad y cobrar, en un flujo directo |
| Papelería | Piezas, paquetes y servicios de copias o impresión |
| Zapatería | Modelo, talla, color, disponibilidad y cambio de talla. No está en el catálogo de giros |
| Ferretería | Unidad de venta, medidas y cantidades fraccionarias |
| Abarrotes | Lectura rápida de códigos y venta por pieza, paquete o peso |
| Restaurante | Productos, recetas y paquetes. No supone comandas, mesas ni cocina |

## Criterios de aceptación de cada entrega

- [ ] Una tarea concreta de la fase (localizar un producto, preparar una venta, registrar un gasto) se completa sin conocer nombres internos.
- [ ] Las diferencias de presentación salen de configuración y se pueden reproducir. No hay pantallas duplicadas por giro.
- [ ] La configuración genérica sigue siendo útil y los permisos siguen vigentes.
- [ ] Ninguna sugerencia cambia datos ni ajustes del propietario.
- [ ] Se prueba lo implementado con un giro concreto y con la configuración genérica, sin exigir funciones de fases futuras.
- [ ] El informe separa pruebas automáticas, revisión visual y uso real. Que pasen las pruebas no demuestra que algo sea intuitivo.

## Propuestas técnicas, sin aprobar

- Reutilizar `ResourceConfig`, las pantallas genéricas, `src/ui` y los catálogos, con prioridades y ayudas declaradas en configuración, sin condicionales por giro repartidos en el código.
- Guardar por separado la sugerencia del sistema y la elección del propietario.
- Sin motores de reglas, IA, servicios, dependencias ni tablas nuevas, salvo una necesidad concreta justificada en su fase.
- Definir en cada caso qué debe estar disponible sin conexión, sin copias nuevas de datos sensibles.

## Decisiones pendientes del propietario

1. Qué ajustes son del negocio, del rol o de la persona, y cómo se guardan.
2. Qué valores iniciales ofrece cada giro, y cómo se representan los mixtos y los no listados.
3. Qué significa exactamente «de mostrador», y si necesita algo más que la «Venta completa» de hoy. *(Lo de «simple» quedó resuelto con la 6.8, el 2026-12-25: es la «Venta rápida», la misma pantalla de Productos con atajos para cobrar en menos toques, sobre los mismos datos, cobro y permisos. Cada quien la elige en su Perfil, en «Forma de vender»; vale para el equipo, no para la cuenta ni el negocio, y de fábrica está la «Venta completa». No depende del giro.)*
4. Qué ocurre al cambiar de giro, sin alterar datos ni ajustes.
5. Si se agrega zapatería al catálogo de giros, y cuándo. Requiere una migración que no está aprobada.
