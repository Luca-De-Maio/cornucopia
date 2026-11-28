# Operación y posventa: devoluciones, armado, rutas, sugerencias y lo que queda para después

**Fecha:** 27/11/2026. **Complementa** `docs/FLUJO-ORDENES.md`. Si algo choca, gana este documento solo en los
puntos que dice explícitamente que reemplaza.

Cada requisito tiene un **ID** (`DEV-01`, `RUT-03`…). El ID tiene que aparecer en el nombre del test que lo prueba,
para que se pueda verificar automáticamente qué está hecho (ver §7).

Los números marcados **[supuesto]** son a medir en el piloto. No se fijan en el código: van en `config.ts` o en la
base para poder cambiarlos sin deploy.

---

## 1. Sumar productos a un pedido ya hecho (reemplaza la regla 4 de §6 de FLUJO-ORDENES)

Un pedido pagado **no se edita**. Para sumar productos se crea un **pedido agregado** colgado del original.

| ID | Requisito |
|---|---|
| AGR-01 | En el link del pedido aparece «Sumar productos» solo si el pedido está `pagado` y no pasó el cierre. |
| AGR-02 | Se crea un pedido nuevo con `parent_id` = pedido original. Hereda dirección, fecha, ventana y cliente; el cliente **no** los puede cambiar. |
| AGR-03 | Sin envío y sin mínimo. Precio y total calculados en el servidor, como cualquier pedido. Se paga aparte. |
| AGR-04 | Un agregado no puede tener agregados (un solo nivel). Máximo 3 agregados por pedido [supuesto]. |
| AGR-05 | Compra, armado, bolsas, etiqueta y ruta tratan padre + hijos pagados como **un solo pedido**: misma parada, mismo número visible (`V-0142`), bolsas calculadas con todos los ítems. |
| AGR-06 | Desde el back office se puede crear un agregado para un cliente (pedido por WhatsApp). Queda en `order_events` quién lo creó. |
| AGR-07 | Para **quitar** productos sigue la regla actual: antes del cierre se cancela el pedido (o el agregado) y se reintegra a saldo. |

Modelo: `ALTER TABLE orders ADD parent_id INTEGER REFERENCES orders(id)`.

---

## 2. Devoluciones y reclamos

Principio: **toda plata que vuelve es una fila** (`credits` para saldo, `refunds` para devolución al medio de pago),
con motivo, monto calculado en el servidor y actor. Nunca se edita un total ni un saldo.

### 2.1 Casos

| Caso | Quién lo inicia | Cuándo | Resolución por defecto | Aprobación |
|---|---|---|---|---|
| **Faltante en el armado** | Armador | Durante el armado | Reintegro a saldo del ítem (o reemplazo si el cliente lo aceptó) | Automática |
| **Diferencia de peso** | Sistema | Al cerrar el pedido | Ajuste a saldo con la tolerancia actual (10 %) | Automática |
| **Reclamo de calidad** (la garantía de la portada) | Cliente, con foto | Hasta 24 h después de `entregado` | Reintegro del 100 % del ítem a saldo; o reposición en el próximo reparto si el cliente lo elige | Automática hasta un tope; arriba, admin |
| **Producto equivocado / faltó en la entrega** | Cliente | Hasta 24 h | Igual que calidad, y cuenta como error de armado | Admin |
| **Entrega fallida** | Repartidor | En el reparto | Reprogramar al próximo reparto o reintegro (decide el admin con el cliente) | Admin |
| **Cancelación antes del cierre** | Cliente o admin | Hasta el cierre | Reintegro total a saldo, o al medio de pago si lo pide | Automática |
| **Botón de arrepentimiento** (Res. SCI 424/2020) | Cliente, sin login | Visible desde la portada | Formulario con número de pedido y teléfono → genera un reclamo tipo `arrepentimiento` con código de trámite | Admin. **Alcance para perecederos a confirmar con el contador o un abogado** |

### 2.2 Requisitos

| ID | Requisito |
|---|---|
| DEV-01 | Tabla `claims` (pedido, ítem, tipo, cantidad, motivo, foto, estado `abierto/aprobado/rechazado/resuelto`, resolución `saldo/reposicion/reembolso`, monto, creado_por, resuelto_por, fechas). |
| DEV-02 | El monto lo calcula el servidor: `precio_del_ítem × cantidad reclamada`, nunca más que lo cobrado por ese ítem. Un ítem no se puede reclamar dos veces por más de lo cobrado. |
| DEV-03 | El cliente reclama desde el link del pedido (número + token). Fuera de las 24 h el botón no aparece y el servidor rechaza igual. |
| DEV-04 | La foto se sube a almacenamiento **privado** (Vercel Blob privado o equivalente). Solo se ve desde el back office con sesión. Tipo y tamaño validados en el servidor (jpg/png/heic, ≤ 8 MB). |
| DEV-05 | Aprobación automática si el monto ≤ $X y el cliente tiene < N reclamos en 30 días [supuestos: $8.000 y 2]. Si no, queda `abierto` para un admin. |
| DEV-06 | Aprobar un reclamo con resolución `saldo` escribe una fila en `credits` en la misma transacción. `reposicion` crea un pedido de $0 marcado como reposición para el próximo reparto. |
| DEV-07 | `reembolso` al medio de pago: **solo admin**, tabla `refunds` con `provider_refund_id UNIQUE`, idempotente. Hasta tener Mercado Pago integrado se registra como transferencia manual con comprobante. |
| DEV-08 | Pantalla **Incidencias**: reclamos abiertos, foto, historial del cliente, botones aprobar/rechazar con motivo obligatorio. |
| DEV-09 | Métricas: reclamos / pedidos, $ reintegrado / venta, reclamos por producto y por armador. Un producto con 2 reclamos en la semana se marca en Compra. |
| DEV-10 | Al aprobar, mensaje al cliente (ver `Notifier`, §6): «Te acreditamos $X por {producto}». |

---

## 3. Armado

La estación de armado ya está especificada en FLUJO-ORDENES §4.2 (por bolsa, pesar, faltante, foto, cerrar). Se
agrega:

| ID | Requisito |
|---|---|
| ARM-01 | **Dos modos**, elegibles por día: *por pedido* (una bolsa por vez, el de §4.2) y *por producto* (se pesa todo el tomate del día y la pantalla dice «bolsa 14·A: 1,2 kg; 15·B: 0,8 kg…»). Con 5–20 pedidos alcanza el primero; se mide el segundo en S3 para ver si baja los minutos por pedido. |
| ARM-02 | Orden de recolección por `products.pick_order` (como están los cajones), lo pesado y duro primero, hojas y huevos al final, frío en su bolsa. |
| ARM-03 | **Control de calidad por muestreo:** 1 de cada 5 bolsas [supuesto] la revisa otra persona antes de cerrarla (escanea y confirma). Se guarda quién controló. Errores encontrados = métrica de armado. |
| ARM-04 | El armador no ve precios ni datos de contacto del cliente: solo parada·bolsa, ítems y cantidades. |
| ARM-05 | Si no hay foto, no se cierra la bolsa. La foto va al almacenamiento privado y al cliente le llega por link con token. |

---

## 4. Distribución y rutas

### 4.1 Datos que hacen falta

| ID | Requisito |
|---|---|
| RUT-01 | **Geocodificar en el checkout**: la dirección se convierte en lat/lng una sola vez y se guarda en el pedido. Se le muestra al cliente un pin: «¿Es acá?». Si cae fuera de las zonas (polígonos en config), no se acepta el pedido. |
| RUT-02 | Geocodificador detrás de una interfaz `Geocoder`. Candidato para CABA: el normalizador de direcciones del Gobierno de la Ciudad (USIG). Alternativa: Google Geocoding. **A evaluar por Codex** (términos de uso, límites, costo). Se envía solo la dirección, nunca nombre ni teléfono. |
| RUT-03 | Config del reparto: punto de salida (depósito), hora de salida, minutos por parada [supuesto 5], velocidad media urbana [supuesto 18 km/h], capacidad del vehículo [supuesto 12 pedidos / 160 kg]. |

### 4.2 Cálculo de la ruta sugerida

Con 5 a 25 paradas y 3 ventanas fijas no hace falta un servicio externo: se resuelve en TypeScript, en milisegundos.

| ID | Requisito |
|---|---|
| RUT-04 | Función pura `suggestRoute(depot, stops, config)` en `src/lib/routing.ts`, con tests. Entrada: paradas con lat/lng, ventana y kg. Salida: orden, hora estimada de llegada por parada, km y minutos totales, y alertas. |
| RUT-05 | Algoritmo: agrupar por ventana (15–17, 17–19, 19–21) y, dentro de cada una, vecino más cercano + mejora 2-opt sobre una matriz de tiempos. Se respeta la ventana: si una parada queda fuera, alerta «Parada 9 llega 19:12, ventana 17–19». |
| RUT-06 | Matriz de tiempos detrás de una interfaz `TravelTimes`. **Ahora:** distancia en línea recta × 1,4 [supuesto] / velocidad media. **Después (diferido):** OSRM o Google Routes con tráfico. Se envían solo coordenadas. |
| RUT-07 | Si los kg o los pedidos superan la capacidad, alerta «hace falta un segundo viaje» y propone el corte (sin resolverlo solo). |
| RUT-08 | Se guarda la ruta sugerida y la aceptada (ver §5) para comparar. Al final del día se cargan los tiempos reales desde los scans de entrega → mejora el supuesto de minutos por parada y velocidad. |

### 4.3 Pantallas

| ID | Requisito |
|---|---|
| RUT-09 | **Ruta (admin):** lista ordenada con hora estimada y alertas, mapa simple opcional, arrastrar para reordenar (recalcula horas), «Aceptar y cerrar ruta» asigna número de parada y bloquea el orden. Se mantiene el modo manual actual como respaldo. |
| RUT-10 | **Reparto (celular del repartidor, rol `repartidor`):** paradas en orden con dirección, ventana, cantidad de bolsas, nota de entrega; botón «Navegar» que abre Google Maps o Waze con las coordenadas de esa parada. Scans de carga y entrega como en FLUJO-ORDENES §4.3. |
| RUT-11 | El repartidor ve el teléfono del cliente solo de su ruta del día, con botón de llamar/WhatsApp, y deja de verlo cuando el pedido pasa a `entregado` o termina el día. |

---

## 5. Sugerencias del sistema: cómo se validan y se aceptan

Regla general: **el sistema sugiere, una persona acepta.** Nada que mueva plata o que el cliente vea se aplica solo,
salvo lo que esta tabla marque como automático.

| Sugerencia | Quién acepta | Automático |
|---|---|---|
| Ruta | Admin, en Ruta | No |
| Cantidad y tipo de bolsas | Armador (puede sumar o restar bolsas) | Se usa como punto de partida |
| Reemplazo de un faltante | Armador, si el cliente aceptó reemplazos | No |
| Aprobación de reclamo | Admin | Sí, bajo el tope de DEV-05 |
| Ajuste de peso | Sistema | Sí, con la tolerancia de config |
| Lista de compra en bultos | Comprador | No (puede editar antes de salir) |

| ID | Requisito |
|---|---|
| SUG-01 | Tabla `suggestions` (tipo, entidad, payload sugerido, payload aceptado, aceptado_por, fechas). |
| SUG-02 | Toda pantalla que muestra una sugerencia guarda lo que se aceptó, aunque sea igual. |
| SUG-03 | Métrica por tipo: % aceptado sin cambios y tamaño medio de la corrección. Si una sugerencia se corrige más del 30 % de las veces [supuesto], se revisan sus supuestos antes de seguir automatizando. |

**Las sugerencias de los agentes de código (Codex o Claude) se validan igual:** cada paso es una rama con su
resumen; se acepta si `npm run typecheck` y `npm test` pasan, si los IDs del paso tienen test (§7) y si una persona
leyó el diff de las partes de dinero, sesiones y permisos. Nada se mergea ni se despliega solo.

---

## 6. Lo que queda para después, pero ya contemplado

Estas funciones **no se construyen en el piloto**, pero el diseño deja el lugar para enchufarlas sin rehacer nada.
Cada una tiene un gancho que sí se hace ahora y un criterio de «listo para activar».

| ID | Función diferida | Gancho que se hace ahora | Se activa cuando |
|---|---|---|---|
| DIF-01 | **Seguimiento en vivo para el cliente** («sos la parada 3, llegamos ~17:40») | `order_events` y scans con hora; ETA por parada guardada al cerrar la ruta (RUT-04) | Rutas aceptadas sin cambios > 70 % y error de ETA medido < 15 min |
| DIF-02 | **GPS del repartidor** | Nada (no se guarda ubicación). El estado sale de los scans | Haya más de un repartidor, con aviso de privacidad para el repartidor |
| DIF-03 | **WhatsApp automático** (API de WhatsApp Business) | Interfaz `Notifier` con implementación `manual`: guarda el mensaje en `notifications` y muestra un botón wa.me con el texto listo | Cuenta de WhatsApp Business verificada y plantillas aprobadas |
| DIF-04 | **Tiempos de viaje con tráfico** (OSRM / Google Routes) | Interfaz `TravelTimes` (RUT-06) | Error de ETA con la estimación simple > 15 min |
| DIF-05 | **Varios vehículos / segundo viaje automático** | Alerta de capacidad (RUT-07) | Más de 25 pedidos por día |
| DIF-06 | **Reembolso automático por Mercado Pago** | Tabla `refunds` y flujo manual (DEV-07) | Mercado Pago integrado (paso 7 de FLUJO-ORDENES) |
| DIF-07 | **Factura electrónica por web service de ARCA** | Campo `invoice_number` en el pedido, carga manual | Definido con el contador quién factura |
| DIF-08 | **Balanza Bluetooth** | La estación de armado acepta el peso de un input; la balanza solo lo completa | Armado > 6 min por pedido con la mayoría del tiempo en tipear pesos |
| DIF-09 | **Encuesta y NPS automáticos** | Link de encuesta en el mensaje de entrega | S3 del piloto |
| DIF-10 | **Visión artificial para elegir calidad** | Fotos de bolsas guardadas con pedido, producto y fecha (ARM-05): es el dataset | ~300 pedidos por semana (informe del crew, fase 3) |

| ID | Requisito para lo diferido |
|---|---|
| DIF-A | Cada función diferida está detrás de un flag en variables de entorno, **apagado por defecto**. Con el flag apagado, sus rutas responden 404 y hay un test que lo prueba. |
| DIF-B | Ninguna integración externa se agrega sin: interfaz propia, implementación falsa para tests, qué datos salen del sistema (nunca teléfono ni nombre si no es imprescindible) y dónde están sus secretos. |
| DIF-C | `docs/TRAZABILIDAD.md` lista todos los IDs con estado `hecho` (y su test), `diferido` (y su gancho) o `pendiente`. |

---

## 6b. Clientes sin cuenta (de `MEMORIA-COMPARTIDA.md`, aprobado 27/11)

| ID | Requisito |
|---|---|
| CLI-01 | Escribir un teléfono en el checkout no prueba que sea de quien compra. Un pedido con un teléfono existente **no** pisa nombre, dirección ni zona del perfil, y **no** usa saldo a favor ni cobra deuda hasta que alguien del negocio verifique el número por WhatsApp (`customers.verified_at`). Hecho en P00. |
| CLI-02 | La verificación registra quién la hizo y con qué evidencia (conversación de WhatsApp desde ese número). Hoy registra solo la fecha; el actor llega con usuarios en P03. |

## 6c. Reajuste cobrable (de `MEMORIA-COMPARTIDA.md`, plan v2 P08, 27/11)

Cuando el peso real supera lo pedido (con el tope del 10 %), la diferencia se cobra como **un cobro adicional
vinculado al pedido**, sin editar el pago original. Primero por transferencia manual; Mercado Pago cuando exista (L1).

| ID | Requisito |
|---|---|
| REA-01 | La diferencia la calcula el servidor con los precios del pedido y el tope de peso vigente. Positiva: una obligación `abierta` por pedido. Cero o negativa: sin cobro (lo negativo queda como saldo a favor). |
| REA-02 | Corregir los pesos anula la versión abierta y emite otra (versión, actor, fecha). El monto de una versión no se edita nunca. |
| REA-03 | Pagar el reajuste exige monto exacto y comprobante único; escribe un asiento compensatorio en `credits` en la misma transacción, así la deuda no se vuelve a cobrar en el próximo pedido. |
| REA-04 | Si la deuda se cobra dentro de otro pedido (cliente verificado), la obligación queda `absorbida` y ya no se puede pagar. Una obligación no se liquida dos veces. |
| REA-05 | El pago de una versión anulada o absorbida se rechaza y pide conciliación manual. Nunca se borra un pago acreditado. |
| REA-06 | El cliente recibe un aviso con el detalle cuando hay reajuste y cuando se acredita su pago (Notifier manual). |

**Pendiente de decisión (no es regla todavía):** si una deuda de reajuste impide entregar el pedido siguiente, y
cuándo vence la solicitud de pago. Hoy no bloquea ni vence.

## 7. Cómo sabemos que se entregó todo

1. **IDs en los tests:** cada test lleva el ID en el nombre (`test("DEV-02 no se reclama más de lo cobrado", …)`).
2. **Script de trazabilidad** `scripts/trazabilidad.mjs`: lee los IDs de este documento y de FLUJO-ORDENES, los busca
   en `tests/`, y lista los que no tienen test y no están marcados `diferido` en `docs/TRAZABILIDAD.md`. Corre con
   `npm run trazabilidad` y forma parte de «terminado».
3. **Prueba del día completo** (Playwright): 5 pedidos (uno con agregado) → pago → cierre → compra → armado con un
   faltante → ruta sugerida y aceptada → carga → 4 entregas y 1 fallida → un reclamo con foto aprobado → cierre del
   día con métricas. Es la prueba que se corre antes de cada jueves.
4. **Por cada regla de seguridad**, el caso permitido y el prohibido (rol equivocado, sesión vencida, id de otro
   pedido, request repetida, fuera de plazo).
