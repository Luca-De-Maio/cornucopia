# Flujo de órdenes: pedido → pago → compra → armado → reparto

Versión 1 · 26/11/2026. Es la especificación que siguen los agentes que programan (ver `prompts/agentes-flujo-ordenes.md`).
Los números marcados **[supuesto]** se reemplazan cuando se midan (§7).

---

## 1. Estados del pedido

Una sola máquina de estados, aplicada en el servidor. Ninguna pantalla cambia `orders.status` directo: todo pasa por
`transition(orderId, to, actor, motivo?)`, que valida la transición y escribe el evento.

```
creado ──pago confirmado──▶ pagado ──cierre del día──▶ confirmado ──scan 1ª bolsa──▶ en_armado
  │                           │                                                        │
  │ vence 2 h / cliente       │ cliente o admin (antes del cierre)          todas las bolsas cerradas
  ▼                           ▼                                                        ▼
cancelado ◀──────────── cancelado (+ reintegro)                                    armado
                                                                                       │ scan al cargar
                                                                                       ▼
                                                     reprogramado ◀── fallido ◀── en_reparto ──▶ entregado
```

| Transición | Quién | Condición |
|---|---|---|
| creado → pagado | webhook de Mercado Pago o admin (transferencia) | monto acreditado == `orders.total` |
| creado → cancelado | sistema | sin pago a las 2 h, o al cierre (lo que pase primero) |
| pagado → cancelado | cliente (link del pedido) o admin | solo antes del cierre; genera reintegro |
| pagado → confirmado | sistema, al cierre (21 h del día anterior) | entra a la lista de compra |
| confirmado → en_armado | armador | escanea la primera bolsa |
| en_armado → armado | sistema | todas las bolsas cerradas y sin ítems pendientes |
| armado → en_reparto | repartidor | escanea **todas** las bolsas al cargar el auto |
| en_reparto → entregado | repartidor | escanea una bolsa en la puerta + foto |
| en_reparto → fallido | repartidor | motivo obligatorio (no atendió, dirección mal, etc.) |
| fallido → reprogramado / cancelado | admin | |

Hoy existen `pendiente_pago, pagado, armado, entregado, fallido, cancelado`. `pendiente_pago` pasa a llamarse `creado`
(migración con `UPDATE`) y se agregan `confirmado, en_armado, en_reparto, reprogramado`.

Cada transición escribe en `order_events (order_id, from, to, actor_id, motivo, created_at)`. No se borra nunca.

## 2. Cómo identificamos un pedido

Tres identificadores, cada uno para una cosa:

| Identificador | Ejemplo | Para qué | Dónde se ve |
|---|---|---|---|
| **Número de pedido** | `V-0142` | hablar con el cliente, buscar en el back office | WhatsApp, mail, back office |
| **Parada + bolsa** | `14·B` | que el armador y el repartidor lo lean a 2 m de distancia | etiqueta, en letra de 40 mm |
| **Código de bolsa** (QR + texto) | `K7Q3-M2` | escanear con el celular; el texto sirve si el QR no se lee | QR en la etiqueta y el código debajo |

**Recomendación: QR y código, los dos.** El QR es lo rápido: la cámara del celular abre la pantalla de la bolsa, sin
lector ni app. El código de 6 caracteres es el respaldo (etiqueta mojada, QR roto) y se tipea en el buscador del back office.

Reglas del código de bolsa:
- 6 caracteres aleatorios en Crockford base32 (sin I, L, O ni U para no confundir), con guion en el medio. Único.
  Con 30 bits sobra para años.
- El QR codifica `https://<dominio>/b/K7Q3M2` y **nada más**: ni nombre, ni teléfono, ni id interno.
- `/b/<código>` solo muestra algo con sesión de staff. Sin sesión responde 404 (no «no autorizado»: no confirma que exista).
- Hoy el QR apunta a `/admin/pedidos/<id>`. Hay que cambiarlo: el id es secuencial y deja adivinar cuántos pedidos hay.

**La parada** se asigna al cerrar la ruta (§4). Antes de eso, la etiqueta lleva la zona y la ventana en grande.

## 3. Bolsas: cuántas lleva un pedido y qué tiene cada una

### 3.1 El modelo (ya calculado: `research/operaciones/calc_cajas.py`)

Cada producto tiene:
- `liters_per_kg`: volumen a granel por kilo. Por clase de forma **[supuesto]**: raíz 1,5 · redonda 1,8 ·
  alargada 2,3 · entera (zapallo, repollo) 1,6 · hoja 6,0 · bandeja 2,5. El maple de 30 huevos ocupa 8 L fijos.
- `crush`: 1 = duro y pesado (abajo), 2 = medio, 3 = frágil (arriba, o en bolsa aparte).
- `storage`: `frio` o `ambiente` (ya existe).

Cada contenedor tiene: litros útiles, llenado máximo (80 %) y peso máximo.
- **Caja ambiente** 40×30×25 cm, 30 L, máximo 12 kg **[supuesto: a cotizar]**.
- **Bolsa térmica frío** 20 L, máximo 8 kg **[supuesto]**.

```
por grupo (frío / ambiente):
  n = max( ceil(litros / (litros_útiles × 0,8)),  ceil(kg / kg_máx),  1 )
reparto en las n bolsas: ordenar por crush asc y kg desc; first-fit por kg;
lo de crush 3 va a la última bolsa y arriba; los huevos siempre en la última bolsa, arriba de todo.
```

### 3.2 Lo que da hoy

| Pedido | $ | kg | L | Cajas | Frío |
|---|---:|---:|---:|---:|---:|
| Canasta para dos | 37.625 | 13,0 | 27 | 2 | 1 |
| Canasta + huevos | 43.535 | 14,9 | 35 | 2 | 1 |
| Familia (canasta ×2 + huevos) | 81.160 | 28,0 | 62 | 3 | 1 |
| Chico (hojas y fruta) | 15.680 | 3,5 | 13 | 1 | 1 |
| Pesado (papa, cebolla, naranja) | 20.380 | 15,0 | 24 | 2 | 0 |

**Lo que dice:** manda el **peso**, no el volumen. La canasta (12,1 kg ambiente) pasa por 100 g el máximo de 12 kg y
necesita 2 cajas, aunque entra en 1 por volumen. Dos decisiones cambian mucho el costo de packaging:
1. **Peso máximo por caja.** Con 15 kg (cartón doble) la canasta va en 1 caja. Con 12 kg, en 2.
2. **¿Hace falta bolsa de frío?** En la canasta solo van 0,9 kg de frío (lechuga y brócoli). Sacarla en invierno
   ahorra una bolsa por pedido; en verano probablemente no.

### 3.3 Qué tiene cada bolsa

- Al pasar a `confirmado`, el sistema crea `bags` y `bag_items` con el reparto de §3.1. La etiqueta se imprime con eso.
- **La etiqueta lista el contenido** de esa bolsa (hasta 10 renglones; si son más, «+ 4 más» y el detalle en el QR).
  Así se sabe qué tiene una caja **sin abrirla y sin celular**.
- Si al armar no entra, el armador toca «abrir otra bolsa»: se crea la bolsa C, se imprime su etiqueta y queda
  registrado el error del modelo (sirve para calibrar §7).

## 4. Back office: el día de reparto

### 4.1 Pantallas (para nosotros)

| Pantalla | Qué hace | Existe |
|---|---|---|
| **Hoy** (nueva, pantalla de inicio) | Contadores por estado, $ cobrado vs. pendiente, bolsas armadas X/Y, alertas (pedidos sin pagar, faltantes, fallidos) | No |
| **Pedidos** | Lista, filtro por estado, detalle con historial de eventos | Sí (sin historial) |
| **Compra** | Consolidado por puesto en bultos. Al volver se carga **lo que se compró y a cuánto**; lo que falta pasa a faltantes | Parcial (falta cargar lo comprado) |
| **Armado** | Estación de armado por bolsa (§4.2) | Hoy es una hoja por pedido |
| **Etiquetas** | Bolsas con contenido, parada y QR (§2 y §3.3) | Parcial |
| **Ruta** | Orden de paradas, «cerrar ruta» asigna el número de parada y bloquea el orden | Parcial |
| **Reparto** (celular del repartidor) | Lista de paradas, escanear al cargar, escanear y sacar foto al entregar, marcar fallido | No |
| **Incidencias** | Faltantes, reemplazos, reclamos con foto, reintegros | No |
| **Cierre del día** | Métricas de §7.2 | No |

### 4.2 Estación de armado (el corazón)

Un celular o una tablet por armador, apoyado en la mesa, y una balanza.

1. El armador escanea la etiqueta de la bolsa (QR) → la pantalla muestra **solo los ítems de esa bolsa**, ordenados
   como están los cajones en el depósito (`products.pick_order`) y con lo pesado primero.
2. En cada ítem por kilo pesa y tipea el peso (después, balanza Bluetooth). Si es por unidad, toca ✓.
3. Si falta un producto o no está bueno: «falta» → elige **reemplazar** (si el cliente lo aceptó en el checkout) o
   **reintegrar**. El reintegro va solo al saldo del cliente.
4. «Cerrar bolsa» solo se habilita sin ítems pendientes. Pide la foto de la bolsa abierta (es la foto que se le manda
   al cliente: «Antes de salir, te mandamos la foto de tu pedido armado»).
5. Cuando se cierra la última bolsa, el pedido pasa a `armado` y se calcula el ajuste de peso (la regla actual de
   tolerancia del 10 % no cambia).

Se registra quién armó, cuándo empezó y cuándo cerró cada bolsa: es lo que mide la productividad (§7).

### 4.3 Carga y entrega

- **Carga:** el repartidor escanea cada bolsa al subirla. El pedido pasa a `en_reparto` recién cuando están todas.
  Si falta una, la pantalla lo dice en rojo («Parada 14: falta la bolsa B de 2»). Es el control que evita el error
  más caro: llegar a la casa con media compra.
- **Entrega:** escanear cualquier bolsa del pedido + foto en la puerta → `entregado` y WhatsApp al cliente.
- **Fallido:** motivo obligatorio. La mercadería vuelve y queda en «Incidencias».

## 5. Checkout: cambios para el cliente

- Elegir qué hacer si falta algo: «Reemplazar por uno parecido» o «No reemplazar y devolver la plata». Por defecto,
  devolver.
- Clave de idempotencia (ver §6): apretar dos veces «Confirmar» no crea dos pedidos.
- El link del pedido (`/pedido/V-0142?t=…`) muestra el estado en vivo: pagado, armando, en camino, entregado.

## 6. Seguridad: reglas que no se negocian

**Dinero**
1. El precio, el envío, el saldo y el total **se calculan siempre en el servidor** con los precios de la base. Del
   navegador solo se aceptan `productId` y `qty` (ya es así: no romperlo).
2. Webhook de Mercado Pago: verificar la firma `x-signature` con el secreto, **consultar el pago a la API de MP**
   (no confiar en el cuerpo), comparar monto y `external_reference`, y procesarlo **idempotente** (tabla `payments`
   con `mp_payment_id UNIQUE`). Un webhook repetido no cambia nada.
3. Toda plata que se mueve (saldo, reintegro, ajuste de peso) es una fila en `credits` con motivo y actor. Nunca un
   `UPDATE` de un saldo.
4. Un pedido `pagado` no se puede editar. Si el cliente quiere cambiar algo: se cancela y se hace otro, antes del cierre.
   **Reemplazada en parte** por el pedido agregado de `docs/OPERACION-Y-POSVENTA.md` §1 (AGR-*): sumar productos
   ya no requiere cancelar.

**Pedidos públicos**
5. El link del cliente usa `number` + `token` (96 bits aleatorios; ya es así). Nunca mostrar un pedido solo por número.
6. Checkout: clave de idempotencia (UUID generado al abrir el checkout, `UNIQUE` en `orders`), límite de 5 pedidos
   por teléfono por día y 20 por IP por hora.
7. Nada de datos personales en URLs ni en el QR. La etiqueta lleva nombre, dirección y ventana (las necesita el
   repartidor), **no** el teléfono ni el monto.

**Back office**
8. Usuarios con nombre y rol en vez de una clave compartida: `admin` (todo), `armador` (armado y etiquetas),
   `repartidor` (solo reparto del día). El ingreso es con usuario y clave; armadores y repartidores pueden usar un PIN
   de 6 dígitos, con bloqueo a los 5 intentos.
9. Sesión con un id aleatorio guardado en la base (tabla `sessions`), vence a las 12 h para armador y repartidor, y
   se puede revocar. Hoy la cookie es un hash fijo de la clave: si se filtra, sirve para siempre. Hay que cambiarlo.
10. Cada acción del servidor valida el rol **en el servidor** (`requireRole("armador")`), no solo esconde el botón.
11. Cada cambio de estado, peso, precio o saldo queda en `order_events` / `audit_log` con quién y cuándo.
12. Los ids que viajan en formularios se validan contra la base (que la bolsa sea del pedido, que el ítem sea de la
    bolsa); nunca se confía en que el formulario es coherente.

**Datos**
13. Backup diario de la base, cuando esté en Postgres. Los teléfonos y direcciones no salen del back office (nada de
    exportar a planillas compartidas).
14. Secretos (`ADMIN_PASSWORD`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`) solo en variables de entorno de Vercel.
    Nunca en el repo ni en logs.

## 7. Qué medimos

### 7.1 Protocolo de medición (las primeras 2 semanas)

Para reemplazar los **[supuesto]**:
- **Volumen por producto:** llenar un balde graduado de 10 L con cada producto, pesarlo y anotar kg y L. Con 25
  productos alcanza; el resto hereda la clase. Se carga en `products.liters_per_kg`.
- **Contenedores:** medir la caja y la bolsa reales. Probar cuántos kg aguanta la caja levantada de las manijas, y
  dejar un 25 % de margen.
- **Cada pedido armado:** el sistema ya guarda bolsas estimadas vs. usadas (§3.3) y kg reales. Después de 30 pedidos,
  ajustar `liters_per_kg` y el llenado hasta que el error baje de 1 bolsa cada 10 pedidos.
- **Frío:** en los primeros repartos de diciembre, termómetro en una caja sin bolsa térmica. Si las hojas llegan
  bien en 2 h, se saca la bolsa de frío.

### 7.2 Métricas del cierre del día

| Métrica | Cómo se calcula | Meta inicial |
|---|---|---|
| Minutos de armado por pedido | cierre de la última bolsa − scan de la primera | < 6 min |
| Errores de armado | reclamos de «faltó» o «vino otra cosa» / pedidos | < 2 % |
| Faltantes | ítems marcados «falta» / ítems | < 3 % |
| Bolsas por pedido (real vs. estimado) | | error < 10 % |
| Kg por pedido y $ por kg | | para costear envío y packaging |
| Ajuste de peso promedio | `orders.adjustment` | entre −2 % y +2 % del subtotal |
| Entregas a tiempo | entregado dentro de la ventana / entregados | > 95 % |
| Entregas fallidas | | < 3 % |
| Minutos por parada | entre entregas consecutivas | para saber cuántos pedidos entran en una ventana |
| Costo de packaging por pedido | bolsas × costo unitario | |
| Merma del día | comprado − vendido − sobrante útil (de Compra) | |

## 8. Modelo de datos (cambios)

```sql
ALTER TABLE products ADD liters_per_kg REAL;           -- null = usar la clase
ALTER TABLE products ADD crush INTEGER NOT NULL DEFAULT 2;
ALTER TABLE products ADD pick_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders   ADD idempotency_key TEXT UNIQUE;
ALTER TABLE orders   ADD substitution TEXT NOT NULL DEFAULT 'reintegrar';  -- 'reemplazar' | 'reintegrar'
ALTER TABLE orders   ADD stop INTEGER;                 -- parada, al cerrar la ruta
ALTER TABLE order_items ADD status TEXT NOT NULL DEFAULT 'pendiente'; -- pendiente|ok|reemplazado|faltante

CREATE TABLE staff    (id, name, role CHECK (role IN ('admin','armador','repartidor')), pass_hash, active, failed_attempts, locked_until);
CREATE TABLE sessions (id TEXT PRIMARY KEY /* 32 bytes aleatorios */, staff_id, expires_at, revoked_at);
CREATE TABLE bags     (id, order_id, code TEXT UNIQUE, letter, kind CHECK (kind IN ('ambiente','frio')),
                       est_kg, est_l, status CHECK (status IN ('abierta','cerrada','cargada','entregada')),
                       packed_by, started_at, closed_at, loaded_at, photo_url, extra INTEGER DEFAULT 0);
CREATE TABLE bag_items (bag_id, order_item_id, qty);
CREATE TABLE order_events (id, order_id, from_status, to_status, actor_id, reason, created_at);
CREATE TABLE payments (id, order_id, provider, provider_payment_id UNIQUE, amount, status, raw_json, created_at);
CREATE TABLE audit_log (id, actor_id, entity, entity_id, action, before_json, after_json, created_at);
```

## 9. Orden de implementación

1. **Estados + eventos + `transition()`** con tests de cada transición válida e inválida.
2. **Usuarios, roles y sesiones** (reemplaza la clave compartida). Tests: el repartidor no entra a precios; una
   sesión revocada no sirve.
3. **Bolsas:** `liters_per_kg`/`crush`, cálculo al confirmar (portar `calc_cajas.py` a `src/lib/logic.ts` como
   función pura con tests), códigos y etiquetas nuevas con contenido y QR a `/b/<código>`.
4. **Estación de armado** por bolsa, con faltantes, reemplazos y foto.
5. **Reparto:** scan al cargar y al entregar.
6. **Checkout:** idempotencia, límites, preferencia de reemplazo.
7. **Mercado Pago:** Checkout Pro + webhook firmado e idempotente.
8. **Hoy + Cierre del día** con las métricas de §7.2.

Postgres (pendiente desde la etapa 1) va antes del paso 7: el webhook necesita una base que persista en Vercel.
