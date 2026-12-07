# Trazabilidad inicial

Fecha: 27/11/2026. Fuente: `FLUJO-ORDENES.md` v1 y `OPERACION-Y-POSVENTA.md` del 27/11. Plan: `PLAN-IMPLEMENTACION.md`.

## Criterio de estado

- **hecho:** requisito completo, test con ID ejecutado y aprobado (caso permitido y prohibido), revisión humana y evidencia del PR. No basta un nombre de test.
- **pendiente:** inexistente o parcial, sin evidencia suficiente. Incluye implementación legacy sin pruebas con ID.
- **diferido:** función DIF-01…DIF-10 fuera de construcción; su gancho y test de flag apagado siguen siendo obligaciones del piloto digital.

Estado inicial: **0 hechos, 66 pendientes, 10 diferidos; 76 IDs**. Los 15 tests actuales no usan IDs y no se ejecutaron en esta sesión. Las filas siguientes asignan trabajo futuro, no certifican comportamiento. No se renombraron tests ni modificaron las especificaciones.

## Cómo se identifican las secciones de FO

FO no tiene IDs literales. Se usan encabezados hoja: `FO-§3.1`, `FO-§4.2`, etc. Una sección sin subsecciones usa `.0` (`FO-§1.0`, `FO-§2.0`, `FO-§5.0`, `FO-§8.0`, `FO-§9.0`). Para seguridad, `FO-§6.1`…`FO-§6.14` son las 14 reglas numeradas bajo §6, no encabezados nuevos. No generar IDs extra para los encabezados padres §3/§4/§6/§7. El requisito completo de una sección se prueba por varios casos aunque comparta ID.

## FLUJO-ORDENES: 27 IDs

| ID | Alcance | Estado | Paso | Test actual con ID |
|---|---|---|---|---|
| FO-§1.0 | Estados, permisos, precondiciones y eventos | pendiente | P02/P06/P08/P16/P21 | — |
| FO-§2.0 | Tres identificadores, códigos/QR y parada al cierre | hecho | P10 | `bags.spec.ts`: «FO-§2.0 …» (Crockford, normalización, `/b/<código>`) |
| FO-§3.1 | Modelo de volumen/peso y distribución | hecho | P10 | `bags.spec.ts`: «FO-§3.1 …» (tope por kg, frío aparte, indivisibles, suma exacta) |
| FO-§3.2 | Cinco fixtures históricos y decisiones de packaging | hecho | P10 | `bags.spec.ts`: «FO-§3.2 …» (los cinco casos de calc_cajas.py) |
| FO-§3.3 | Crear bolsas al confirmar, contenido y bolsa extra | hecho | P10/P12 | `bags.spec.ts`: «FO-§3.3 …» (al cierre, idempotente, abrir/quitar sin perder ítems) |
| FO-§4.1 | Pantallas y operación del día | pendiente | P03/P08/P10/P12/P13/P15/P16/P18/P19 | — |
| FO-§4.2 | Estación de armado por bolsa | pendiente | P12 | — |
| FO-§4.3 | Carga, entrega y fallido | pendiente | P16 | — |
| FO-§5.0 | Checkout, sustitución, idempotencia y estado público | hecho | P06/P07 | `checkout.spec.ts` + `legal.e2e.spec.ts` + `security.e2e.spec.ts`: «FO-§5.0 …» (reemplazo, consentimiento, estado en vivo) |
| FO-§6.1 | Dinero calculado en servidor | hecho | P04/P06 | `checkout.spec.ts`: «FO-§6.1 …» (precio de la base, qty/ids inválidos o repetidos) |
| FO-§6.2 | Firma, consulta API y pago idempotente | pendiente | P21 | — |
| FO-§6.3 | Libro inmutable con motivo/actor | hecho | P02/P08/P12/P17 | `data.spec.ts` + `states.spec.ts`: «FO-§6.3 …» (triggers sin UPDATE/DELETE, actor y op_key) |
| FO-§6.4 | Pedido pagado inmutable, excepción agregados | hecho | P02/P09 | `states.spec.ts`: «FO-§6.4 permite cancelar…» / «FO-§6.4 rechaza…después del cierre» |
| FO-§6.5 | Número + token público | hecho | P06 | `checkout.spec.ts` + `security.e2e.spec.ts`: «FO-§6.5 …» (token en tiempo constante, 30 días, no-referrer) |
| FO-§6.6 | Idempotencia y límites checkout | hecho | P06 | `checkout.spec.ts` + `security.e2e.spec.ts`: «FO-§6.6 …» (UUID+huella, 5/teléfono/24 h, 20/IP/h, cupo) |
| FO-§6.7 | Minimización en URL/QR/etiquetas | hecho | P10/P11/P14/P16 | `labels.e2e.spec.ts`: «FO-§6.7 …» (etiqueta sin teléfono ni monto, QR solo con código, 404 sin sesión) |
| FO-§6.8 | Usuarios, roles y PIN | hecho | P03 | `staff.spec.ts` + `roles.e2e.spec.ts`: «FO-§6.8 …» (scrypt, PIN, bloqueo 5/15 min) |
| FO-§6.9 | Sesiones aleatorias, vencimiento y revocación | hecho | P03 | `staff.spec.ts` + `roles.e2e.spec.ts`: «FO-§6.9 …» (12 h, hash del token, revocación, cookie vieja) |
| FO-§6.10 | Autorización servidor | hecho | P03/P22 | `staff.spec.ts` + `roles.e2e.spec.ts`: «FO-§6.10 …» (requireRole en páginas y acciones, roles en transition) |
| FO-§6.11 | Auditoría de estado/peso/precio/saldo | hecho | P02/P03/P12 | `states.spec.ts`: «FO-§6.11 …» (order_events y audit_log de solo agregar) |
| FO-§6.12 | Pertenencia de ids y fecha | hecho | P03/P06/P12/P16 | `packing.spec.ts` + `delivery.spec.ts`: «FO-§6.12 …» (ítem de la bolsa, código validado, fecha del servidor) |
| FO-§6.13 | Backup y privacidad de datos | pendiente | P05/P07 | — |
| FO-§6.14 | Secretos en entorno | pendiente | P03/P05/P21 | — |
| FO-§7.1 | Medición de productos, contenedores, bolsas y frío | pendiente | P13/P19 | — |
| FO-§7.2 | Todas las métricas del cierre | hecho | P19 | `metrics.spec.ts`: «FO-§7.2 …» (día conocido, «sin datos», cierre versionado) |
| FO-§8.0 | Modelo de datos y migraciones | pendiente | P02/P03/P05/P06/P09/P10/P11/P13/P15/P17 | — |
| FO-§9.0 | Orden y gate de implementación | pendiente | P01/P22 | — |

## OPERACION-Y-POSVENTA: 49 IDs

| ID | Estado | Paso / gancho | Test actual con ID |
|---|---|---|---|
| AGR-01 | hecho | P09 | `aggregates.spec.ts` (+ `agregados.e2e.spec.ts`): «AGR-01 permite…» / «AGR-01 rechaza…» |
| AGR-02 | hecho | P09 | `aggregates.spec.ts` (+ `agregados.e2e.spec.ts`): «AGR-02 permite…» / «AGR-02 rechaza…» |
| AGR-03 | hecho | P09 | `aggregates.spec.ts` (+ `agregados.e2e.spec.ts`): «AGR-03 permite…» / «AGR-03 rechaza…» |
| AGR-04 | hecho | P09 | `aggregates.spec.ts` (+ `agregados.e2e.spec.ts`): «AGR-04 permite…» / «AGR-04 rechaza…» |
| AGR-05 | hecho | P09/P10/P13/P15 | `aggregates.spec.ts` (+ `agregados.e2e.spec.ts`): «AGR-05 permite…» / «AGR-05 rechaza…» |
| AGR-06 | hecho | P09 | `aggregates.spec.ts` (+ `agregados.e2e.spec.ts`): «AGR-06 permite…» / «AGR-06 rechaza…» |
| AGR-07 | hecho | P09 | `aggregates.spec.ts` (+ `agregados.e2e.spec.ts`): «AGR-07 permite…» / «AGR-07 rechaza…» |
| DEV-01 | hecho | P07/P17 | `claims.spec.ts`: «DEV-01 …» |
| DEV-02 | hecho | P17 | `claims.spec.ts`: «DEV-02 …» (monto del servidor, tope por ítem, sin contar faltantes reintegrados) |
| DEV-03 | hecho | P17/P18 | `claims.spec.ts`: «DEV-03 …» (número+token, 24 h, ítem del pedido) |
| DEV-04 | pendiente | P11/P18 | — |
| DEV-05 | hecho | P17 | `claims.spec.ts`: «DEV-05 …» (tope y reclamos en 30 días por variable de entorno) |
| DEV-06 | hecho | P17 | `claims.spec.ts`: «DEV-06 …» (saldo o reposición $0, una vez) |
| DEV-07 | hecho | P17 | `claims.spec.ts`: «DEV-07 …» (transferencia con comprobante único, solo admin) |
| DEV-08 | pendiente | P18 | — |
| DEV-09 | hecho | P19 | `metrics.spec.ts`: «DEV-09 …» (por pedido, producto y armador; 2 en la semana marca en Compra) |
| DEV-10 | hecho | P08/P18 | `incidents.spec.ts`: «DEV-10 …» (mensaje manual en la misma transacción, sin duplicar) |
| ARM-01 | pendiente | P12/P20 | — |
| ARM-02 | hecho | P10/P12/P20 | `bags.spec.ts`: «ARM-02 …» |
| ARM-03 | hecho | P12/P20 | `packing.spec.ts`: «ARM-03 …» (muestreo 1 de N, control ajeno, sin autocontrol) |
| ARM-04 | hecho | P03/P12/P20 | `packing.spec.ts`: «ARM-04 …» + `labels.e2e.spec.ts` (sin precio ni teléfono) |
| ARM-05 | pendiente | P11/P12/P20 | — |
| RUT-01 | pendiente | P14 | — |
| RUT-02 | pendiente | P14 | — |
| RUT-03 | pendiente | P15 | — |
| RUT-04 | pendiente | P15 | — |
| RUT-05 | pendiente | P15 | — |
| RUT-06 | pendiente | P15 | — |
| RUT-07 | pendiente | P15 | — |
| RUT-08 | pendiente | P15/P16 | — |
| RUT-09 | pendiente | P15 | — |
| RUT-10 | hecho | P16 | `delivery.spec.ts`: «RUT-10 …» (paradas, bolsas, Navegar sin datos personales) |
| RUT-11 | hecho | P03/P16 | `delivery.spec.ts`: «RUT-11 …» (teléfono solo el día y hasta entregar) |
| SUG-01 | hecho | P10/P13/P15 | `bags.spec.ts`: «SUG-01 …» |
| SUG-02 | hecho | P10/P12/P13/P15 | `bags.spec.ts`: «SUG-02 …» |
| SUG-03 | hecho | P19 | `metrics.spec.ts`: «SUG-03 …» (aceptaciones iguales cuentan; >30 % pide revisar, no cambia config) |
| DIF-01 | diferido | P02/P15/P16: Eventos/scans con hora y ETA aceptada persistida; sin seguimiento público. Gancho pendiente. | — |
| DIF-02 | diferido | P16: Solo scans; ninguna ubicación GPS ni permiso de geolocalización del repartidor. Gancho pendiente. | — |
| DIF-03 | diferido | P08: Notifier manual, notifications y botón wa.me; sin API Business. Gancho hecho en P07 v2 (`src/lib/notifier.ts`, `/admin/avisos`). | — |
| DIF-04 | diferido | P15: TravelTimes local con fake; sin proveedor de tráfico. Gancho pendiente. | — |
| DIF-05 | diferido | P15: Alerta de capacidad y corte sugerido, aceptación humana; sin optimizador multivehículo. Gancho pendiente. | — |
| DIF-06 | diferido | P17: Refunds y transferencia manual con comprobante; no llama API MP de reintegros. Gancho pendiente. | — |
| DIF-07 | diferido | P07: invoice_number y carga manual; sin web service ARCA. Gancho pendiente. | — |
| DIF-08 | diferido | P12: Input de peso validado; sin Bluetooth. Gancho pendiente. | — |
| DIF-09 | diferido | P08/P16: Link de encuesta en mensaje manual de entrega; sin envío/recordatorio automático. Gancho hecho en P07 v2 (`SURVEY_URL`). | — |
| DIF-10 | diferido | P11/P12: Fotos privadas relacionadas con pedido/productos/fecha; sin modelo ni proveedor de IA. Gancho pendiente. | — |
| DIF-A | hecho | P01 | `features.spec.ts`: «DIF-A permite un handler falso…» / «DIF-A rechaza…»; rutas 404 por cada DIF-01…10 |
| DIF-B | pendiente | P01/P05/P11/P14/P21 | — |
| DIF-C | hecho | P01 | `trazabilidad.spec.ts` (6 tests) + `npm run trazabilidad` |

## Flags y criterios de activación

P01 registra los flags `FEATURE_DIF_01`…`FEATURE_DIF_10`, todos false por defecto. P22 verifica que ninguna configuración de producción propuesta los active. Un flag no equivale a autorización para construir o habilitar la función. No se agregan SDKs, credenciales ni llamadas de esas funciones.

| ID | Ruta reservada a probar con flag off | Criterio de la spec; requiere futura decisión |
|---|---|---|
| DIF-01 | `/api/futuro/seguimiento` | Rutas sin cambios >70 % y error ETA <15 min. |
| DIF-02 | `/api/futuro/gps` | Más de un repartidor y aviso de privacidad. |
| DIF-03 | `/api/futuro/whatsapp` | Cuenta verificada y plantillas aprobadas. |
| DIF-04 | `/api/futuro/trafico` | Error ETA simple >15 min. |
| DIF-05 | `/api/futuro/multivehiculo` | Más de 25 pedidos/día. |
| DIF-06 | `/api/futuro/reembolso-mp` | MP integrado y aprobación específica para activar. |
| DIF-07 | `/api/futuro/factura-arca` | Contador define quién factura y autoriza integración. |
| DIF-08 | `/api/futuro/balanza` | Armado >6 min y tipeo como mayor demora. |
| DIF-09 | `/api/futuro/encuesta` | S3 y decisión de activar. |
| DIF-10 | `/api/futuro/vision` | Aproximadamente 300 pedidos/semana y decisión de activar. |

Las rutas son **propuestas de contrato**, hoy no existen. P01 agrega solo guard/registro, no funcionalidad. Para cada ID: `DIF-xx permite el gancho manual previsto` y `DIF-xx rechaza ruta con flag apagado (404 y cero llamadas)`. Un test adicional `DIF-A permite handler falso con flag habilitado` prueba el guard sin construir la función real. Repetir para GET/POST que se reserven y usuario anónimo/staff; 404 uniforme incluso si se conoce un ID válido. Los ganchos de P08/P12/P15/P17 no quedan deshabilitados por el flag de la función futura.

## Diseño de scripts/trazabilidad.mjs (se implementa en P01)

**Entradas:** ambos documentos fuente, este archivo, `tests/**/*.spec.ts`, configuración Playwright y reporte JSON de la corrida. Sin red ni nuevas dependencias: Node y TypeScript ya disponible. Solo lectura; no cambia estados automáticamente.

1. Resolver paths desde la raíz de web. Extraer IDs de filas de requisitos de OPERACION (no de ejemplos de texto); validar únicos. Derivar IDs FO de encabezados y numeración de §6 según el mapa anterior. Si cambia estructura/numeración inesperadamente, fallar y pedir actualizar el mapa; no adivinar.
2. Parsear las dos tablas de inventario de este documento (no tablas de flags ni texto libre). Validar conjuntos exactos: 49 OP y 27 FO en esta versión, cada ID una vez, estado en hecho/pendiente/diferido. Detectar IDs nuevos, eliminados, repetidos o desconocidos. Una función DIF no puede pasar a hecho solo porque tenga gancho.
3. Leer AST de tests con TypeScript: contar títulos literales de `test(...)`, incluidos casos dentro de describe, nunca comentarios/imports/strings sueltos. Exigir ID exacto delimitado, no coincidencia `DEV-01` dentro de `DEV-010`. Los casos parametrizados tienen que producir títulos con ID verificables en el reporte; no aceptar interpolaciones imposibles de resolver estáticamente como evidencia.
4. Cruzar con descubrimiento/ejecución real de Playwright. Un test encontrado pero excluido por `testMatch`, skipped, fixme o fallido no prueba cumplimiento. Un `test.only` falla el control. Exigir como mínimo un permitido y un prohibido por ID implementado; el reporte identifica título, archivo, resultado y evidencia de ejecución. No inferir que todo un requisito está cubierto por ese mínimo: el reviewer valida la matriz funcional del PR.
5. Listar pendientes sin tests y pendientes con cobertura parcial. Para hecho exigir el par pasado, archivo/título registrado en la fila y referencia a revisión/PR. Para diferido exigir gancho, paso responsable, flag/ruta off con test y criterio de activación; **la exención no oculta la falta de gancho o guard**. Informar por separado estado de función y evidencia del gancho.
6. Salida humana y JSON: totales por estado, faltantes, IDs desconocidos/duplicados, tests no ejecutados, ganchos pendientes y enlaces de evidencia. No incluir clientes, teléfonos, rutas de objetos privados ni tokens.
7. `npm run trazabilidad` será reporte completo con validación estructural: exit 1 ante incoherencias, hecho sin evidencia o diferido sin contrato; los pendientes conocidos se listan sin hacer imposible una migración incremental. `npm run trazabilidad -- --ids <IDs-del-PR>` exige cobertura/evidencia para los IDs entregados en ese PR; `--strict` falla por cualquier pendiente no diferido y por gancho/flag sin evidencia. El gate de apertura declara explícitamente su conjunto; el de entrega completa usa strict. No introducir baseline que silencie IDs nuevos.
8. Cada PR: typecheck → tests (reporte JSON) → trazabilidad general y por IDs → revisión humana. Antes del jueves: circuito completo del perfil que realmente se opere. Guardar reporte sin PII como artefacto, no fingir que el grep ejecutó tests.

**Tests del script:** `DIF-C permite inventario completo y evidencia válida`; `DIF-C rechaza ID faltante/desconocido/duplicado`; `DIF-C rechaza comentario como cobertura`; `DIF-C rechaza test excluido/skipped/only`; `DIF-C rechaza hecho sin par ejecutado`; `DIF-A rechaza diferido sin test 404`; `FO-§9.0 permite gate parcial explícito`; `FO-§9.0 rechaza strict con pendientes`. Fixtures sintéticos, sin ejecutar lógica real desde el parser.

## Evidencia legacy que se conserva sin declararla completa

`logic.spec.ts` prueba cotización, crédito, peso, consolidación y corte en UTC. `flow.spec.ts` prueba tienda, login compartido y circuito antiguo. P01/P02/P06 los adaptan y agregan IDs: el flujo que arma impagos, el acceso por teléfono al crédito y la entrega sin scan no son regresiones deseables. P05 agrega pruebas contra Postgres: un falso no acredita concurrencia ni restauración reales.

Las condiciones operativas A1–F7 y G1–G9 no pertenecen al inventario funcional de estos dos documentos: se mapean en §5 del plan y se cierran con evidencia técnica o humana según corresponda. No confundir un test verde con contador, seguro, cadena de frío o habilitación resueltos.

## Agregados en la revisión v2 (27/11)

| ID | Alcance | Estado | Paso v2 | Test con ID |
|---|---|---|---|---|
| CLI-01 | Saldo y perfil solo con número verificado | hecho | P00 | `data.spec.ts` y `flow.spec.ts`: «CLI-01 permite…» / «CLI-01 rechaza…» |
| CLI-02 | Actor y evidencia de la verificación | pendiente | P03 | — |
| REA-01 | Diferencia en servidor; obligación abierta solo si es positiva | hecho | P08 v2 | `reajuste.spec.ts`: «REA-01 permite…» / «REA-01 rechaza…» |
| REA-02 | Corrección: nueva versión, monto inmutable | hecho | P08 v2 | `reajuste.spec.ts`: «REA-02 permite…» / «REA-02 rechaza…» |
| REA-03 | Pago exacto con comprobante y asiento compensatorio | hecho | P08 v2 | `reajuste.spec.ts`: «REA-03 permite…» / «REA-03 rechaza…» |
| REA-04 | Absorción en otro pedido; no liquidar dos veces | hecho | P08 v2 | `reajuste.spec.ts`: «REA-04 permite…» / «REA-04 rechaza…» |
| REA-05 | Versión anulada o absorbida: rechazo y conciliación | hecho | P08 v2 | `reajuste.spec.ts`: «REA-05 permite…» / «REA-05 rechaza…» |
| REA-06 | Avisos de reajuste y de pago acreditado | hecho | P08 v2 | `reajuste.spec.ts`: «REA-06 permite…» / «REA-06 rechaza…» |

FO-§1.0 sigue **pendiente** después de P02: la tabla de transiciones, los eventos y el trigger están hechos, pero quedan dos transiciones interinas (cierre manual → P05; hoja de pesos → P12) y faltan las condiciones de escaneo de bolsas (P10/P12/P16).

### Notas de P05 (27/11/2026)

- FO-§5.0 sigue **pendiente**: la preferencia de reemplazo y la idempotencia están hechas; el estado «en vivo» del
  link público y el arrepentimiento son de P06.
- FO-§8.0 sigue **pendiente**: el cierre y el vencimiento ya corren como `sistema` (job `/api/jobs/cierre` con
  `CRON_SECRET`, cron diario 21:05 AR en `vercel.json`, y vencimiento perezoso al abrir Pedidos y en cada
  `transition()`), pero el modelo de datos completo depende de pasos posteriores.
- Se quitó la transición interina P05 (staff `pagado → confirmado`). El botón «Cerrar el día» ahora llama al mismo
  cierre del sistema y deja al admin en el actor (`cierre:staff:N`).
- Límite: el cupo (`DAY_CAPACITY`, 40 por defecto) es uno solo por fecha; cupos por día de la semana y excepciones
  (un miércoles especial) quedan para P18.

### Notas de P06 (27/11/2026)

- Términos, privacidad y arrepentimiento son **borradores**: cada página lo dice arriba. Titular, CUIT, domicilio y
  correo salen de `LEGAL_TITULAR`, `LEGAL_CUIT`, `LEGAL_DOMICILIO` y `LEGAL_EMAIL`. Si faltan, se muestran como
  «[pendiente de confirmar]», sin rellenar con nada inventado. Cambiar `TERMS_VERSION` en `src/lib/legal.ts` cuando
  llegue el texto profesional.
- DEV-01 sigue **pendiente**: la tabla `claims` ya tiene todas las columnas de la especificación, pero en P06 solo se
  usa el tipo `arrepentimiento`. El resto (calidad, montos, resoluciones) es de P17.
- DIF-07 sigue **diferido**: solo existe el campo `invoice_number` cargado a mano y auditado. La factura se sigue
  haciendo en ARCA.

### Notas de P07 (27/11/2026)

- Confirmar un pago manual exige monto exacto y número de operación; queda una fila en `payments`
  (`provider_payment_id` UNIQUE = medio + comprobante, de solo agregar). El mismo comprobante no sirve en otro pedido.
- Cada cambio de estado deja un aviso en `notifications` en la misma transacción (clave única por evento). No hay envío
  automático: «Abrir en WhatsApp» lo marca enviado y abre wa.me con el texto. No se avisa «confirmado» (interno) ni el
  vencimiento de un pedido que nunca se pagó.
- DEV-10 sigue **pendiente**: el aviso «Te acreditamos $X por {producto}» ya existe (`enqueue(…, "credito")`), pero
  lo dispara la aprobación de reclamos de P17.
- `SITE_URL` (variable nueva) arma el link del pedido dentro del mensaje; sin ella, el mensaje lleva solo el número.

### Notas de P08 v2 (27/11/2026)

- Reajuste en `src/lib/reajuste.ts` + tabla `adjustment_charges` (una versión abierta por pedido, monto inmutable por
  trigger, sin borrado). Lo cobrable es lo que debe el pedido sin pasar la deuda total del cliente.
- Una cancelación posterior que devuelva una deuda ya absorbida no reabre sola la obligación: el admin usa «Revisar
  reajuste» en el detalle del pedido.
- Queda **pendiente de decisión** (no es regla): si la deuda bloquea la próxima entrega y cuándo vence la solicitud.

### Notas de P09 (27/11/2026)

- Agregado = pedido con `parent_id`, número visible `V-0142-A1`, su propio token y su propio pago. Hereda todo del
  padre desde la base. Sin envío, sin mínimo y sin usar saldo.
- Familia: el padre no sale a reparto si un agregado pago no está armado; al salir, entregarse o fallar, los agregados
  lo siguen con actor `familia:<número>:<usuario>`. Cancelar el padre cancela sus agregados (con reintegro si estaban
  pagos). Ruta y etiquetas muestran una sola parada y una sola etiqueta; la compra suma los ítems una vez.
- El armado sigue siendo por pedido (cada agregado tiene su hoja). Con las bolsas de P10 se arman juntos.
- Se agregó `sistema` como actor de `pagado → cancelado` (solo para la cascada de la familia; sigue exigiendo cierre
  no vencido y motivo).

### Notas de P10 (27/11/2026)

- Modelo de bolsas portado a `src/lib/logic.ts` (`bagCount`, `planBags`); clases de forma, litros y fragilidad son
  [supuesto] hasta medir. Contenedores en `CONTAINERS` (caja 30 L / 12 kg, frío 20 L / 8 kg, decisión d08). Cada bolsa
  guarda la versión del modelo (`BAG_MODEL`).
- Las bolsas se crean al cierre del día (y, si falta alguna, al abrir Etiquetas). Una etiqueta por bolsa: parada·bolsa
  si hay ruta, si no zona y ventana; contenido hasta 10 renglones + «+N más»; QR solo con `/b/<código>`.
- Pendiente de prueba física: si 100 × 60 mm alcanza para letra de 40 mm + contenido (decidir tamaño de etiqueta).
- El QR ahora lleva `SITE_URL` si está configurada; si no, el host de la request.

### Notas de P12 (27/11/2026)

- Estación por bolsa en `/b/<código>` (`src/lib/packing.ts`): escanear → `en_armado` de toda la familia; pesar o ✓;
  faltante → reintegro al saldo (op_key `falta:<bolsa>:<ítem>`) o reemplazo solo si el cliente eligió «reemplazar»
  (sin recargo, propuesta d09; queda en `suggestions`). Cerrar la última bolsa → `armado` como **sistema**, con el
  ajuste de peso sumando las partes de cada ítem (lo que faltó no genera ajuste: ya se reintegró).
- Muestreo de control: `REVIEW_EVERY` (default 5, [supuesto]); quien armó no controla.
- Bolsa cerrada: triggers que impiden borrarla o reabrirla. Una bolsa con ítems resueltos no se quita.
- La hoja de pesos quedó solo para que el admin **corrija** un pedido ya armado. Se quitó la arista interina
  confirmado→armado: ya no quedan aristas interinas de P12.
- **Siguen pendientes:** FO-§4.2 y ARM-05 (la foto obligatoria depende de P11/d05; hoy se cierra sin foto y la pantalla
  lo avisa), ARM-01 (falta el modo por producto, P20), FO-§6.12 (se completa con P16).
- Faltan de P12 los tests de concurrencia con dos procesos (SQLite serializa las transacciones; se revisa al migrar
  a Postgres en P04) y de sesión revocada en la estación (lo cubre `requireRole` en `staff.spec.ts`).

### Notas de P13 (27/11/2026)

- Compra en `/admin/compras` (`src/lib/purchases.ts`): sugerido en bultos (pedidos confirmados) → el admin corrige y
  acepta por puesto (queda en `suggestions` aunque sea igual, SUG-02) → al volver carga recibido, costo total y
  descarte. Recibido − descarte − pedido < 0 aparece como faltante; el armado lo resuelve (P12).
- Rechazos: impagos fuera de la lista, armador sin permiso, producto ajeno al día, descarte > recibido, negativos,
  costo con centavos, recibido > 2× lo aceptado (error de unidad), cambiar lo aceptado después de recibir.
- Mediciones (FO §7.1): `recordMeasurement` crea una versión nueva (historial sin UPDATE/DELETE) y actualiza
  `products.liters_per_kg`. Cada sugerencia de bolsas guarda en `inputs_json` qué versión de cada producto usó:
  recalibrar no cambia lo ya sugerido.
- **Siguen pendientes:** FO-§4.1 (pantallas del día: faltan ruta, reparto, incidencias y cierre, P15–P18) y FO-§7.1
  (medir 25 productos de verdad y comparar a los 30 pedidos: es trabajo físico de S1/P19; no se cargaron mediciones
  inventadas). El ticket de compra en foto espera P11.

### Notas de P14 (28/11/2026) — núcleo hecho, bloqueado por d06

- `src/lib/geo.ts`: interfaz `Geocoder` (sin proveedor real hasta d06; tests con un falso), `normalizeAddress` (solo
  calle, altura y localidad salen al proveedor), caché por consulta normalizada (una dirección igual no se vuelve a
  consultar; un servicio caído no se guarda), punto en polígono, `confirmPin` (≤150 m de lo geocodificado [supuesto]
  y dentro de zona: una coordenada adulterada no confirma), `changeAddress` (invalida pin y verificación).
- Checkout: con `DELIVERY_ZONES` cargada, fuera de zona o dirección ambigua se rechaza **en el servidor**. Sin zonas
  (hoy) no cambia nada y el pedido queda `sin_verificar`. Los pedidos viejos quedan `sin_verificar`: no se inventan
  coordenadas.
- **Siguen pendientes:** RUT-01 (pin «¿Es acá?» en el checkout: requiere proveedor de mapa/tiles, d06), RUT-02
  (evaluar términos, límites y costo de USIG antes de conectarlo), DIF-B. Los polígonos los valida operaciones.

### Notas de P16 (28/11/2026)

- `/admin/reparto` (`src/lib/delivery.ts`): escanear o tipear el código para **cargar** (todas las bolsas →
  `en_reparto`; si falta: «Parada N: falta la bolsa B de 2») y **entregar** (una bolsa → `entregado`). Repetir no
  duplica; los scans y los intentos no se editan ni se borran. Tipeado queda marcado `manual`.
- La máquina de estados exige los scans al repartidor (checks `carga`/`entrega`); el admin puede hacerlo a mano y
  queda en el historial con su actor. En Ruta el repartidor ya no tiene los botones directos.
- Teléfono: el repartidor lo ve solo el día del reparto y mientras el pedido está armado o en camino (Ruta y
  Reparto). «Navegar» manda coordenadas confirmadas o calle+altura, nunca piso, nombre ni teléfono. Sin GPS.
- Reprogramar: solo admin, con motivo, referido al último intento fallido. **Pendiente de decisión:** a qué fecha
  vuelve y si cobra envío otra vez (hoy queda «reprogramado» para gestionarlo a mano).
- **Siguen pendientes:** FO-§4.3 (la foto en la puerta espera P11/d05). Fallido → Incidencias se completa en P17.

### Notas de P17 (28/11/2026)

- `src/lib/claims.ts`: el cliente reclama desde su link (calidad, faltante, producto equivocado) dentro de las 24 h.
  El servidor calcula el monto: precio × cantidad, con tope en lo cobrado por ese ítem (peso real; lo que ya se
  reintegró como faltante en el armado no cuenta) menos lo ya reclamado. Todo dentro de una transacción.
- Aprobación automática si monto ≤ `CLAIM_AUTO_MAX` (8.000) y < `CLAIM_AUTO_PER_30D` (2) reclamos en 30 días:
  acredita saldo en la misma operación (op_key `claim:<id>`). **Los valores son [supuesto] hasta d07.**
- El admin, en Incidencias: aprobar con saldo, con reposición (pedido de $0 con precio 0, ya pagado, para la próxima
  fecha con cupo; una sola vez por reclamo), rechazar con motivo, o registrar la devolución por transferencia con
  comprobante (`refunds`: clave única, sin UPDATE/DELETE). No hay API de reembolso de Mercado Pago.
- **Siguen pendientes:** DEV-04 (foto privada, P11/d05; con almacenamiento activo la foto pasa a ser obligatoria),
  DEV-08 (pantalla de Incidencias completa con historial, P18), DEV-10 (aviso «te acreditamos $X», P18).

### Notas de P18 (28/11/2026)

- Incidencias: reclamos con producto, cantidad, monto e historial del cliente (entregados, reclamos por estado,
  acreditado por reclamos); aprobar con saldo o reposición, rechazar con motivo, devolver por transferencia; además
  entregas fallidas (último intento y motivo) y faltantes/reemplazos del armado.
- Cada resolución deja el aviso en `notifications` (Avisos) en la misma transacción: crédito, rechazo con motivo,
  reposición con número de pedido, devolución. Nada se manda solo.
- El arrepentimiento sigue por su canal (sin tope ni ventana de 24 h) y no se resuelve con los botones de calidad.
- **Siguen pendientes:** DEV-04 y DEV-08 (falta la foto del reclamo: P11/d05). Falta un e2e del formulario del cliente
  (cubierto en servidor por `claims.spec.ts`; la pantalla lo oculta fuera de las 24 h).

### Notas de P19 del plan / P18 del tablero (28/11/2026)

- `/admin/cierre` (`src/lib/metrics.ts`): las 11 métricas de FO §7.2 con numerador/denominador y meta. Pedidos por
  familia (los agregados no suman pedidos). Si falta el dato o el denominador es 0: «sin datos», nunca un supuesto.
  Packaging solo con `PACKAGING_COST_PER_BAG`; merma = costo prorrateado del descarte cargado en Compra.
  «Minutos por parada» es entre entregas consecutivas (incluye la entrega, no es solo viaje).
- «Guardar cierre» agrega una versión con snapshot JSON y observaciones (sin UPDATE/DELETE).
- DEV-09 en la misma pantalla (últimos 7 días) y alerta en Compra para productos con 2+ reclamos en la semana.
- SUG-03 por tipo (bolsas, compra); el reemplazo del armador no entra porque no tiene un valor sugerido. Más de 30 %
  corregido muestra «revisar supuestos» y no toca la configuración.
- **Pendiente:** FO-§7.1 (las mediciones físicas de S1); falta un caso de prueba con agregados en el mismo día.

### Notas de P19 del tablero / P22 del plan (28/11/2026) — ensayo hecho, apertura NO autorizada

- `tests/day.spec.ts`: día completo con 5 familias (una con agregado), pago, cierre (dos veces), compra con un
  faltante, armado por bolsa, ruta a mano, carga por scans, 4 entregas + 1 fallida, reclamo aprobado solo, métricas
  y cierre guardado. Cada paso se repite para comprobar que no duplica plata, eventos ni avisos. 210/210 tests.
- **FO-§9.0 sigue pendiente** a propósito: el gate pide backup restaurado y concurrencia contra Postgres (P04
  bloqueado), fotos (P11), dirección y ruta sugerida (P14/P15, d06), y revisión humana de dinero y permisos (d12).
  El ensayo es evidencia para la decisión, no la decisión. No se desplegó nada.
