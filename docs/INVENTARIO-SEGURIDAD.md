# Inventario de entradas al servidor y secretos

**Actualizado:** 28/11/2026 (P19 del plan). Se actualiza en cada paso que agregue o cambie una acción, una ruta o una variable de
entorno. La regla de actor de cada fila es la aprobada en el plan v2 (decisión 3).

## Entradas al servidor

| Entrada | Tipo | Actor | Control hoy | Control objetivo (paso) |
|---|---|---|---|---|
| `loginAction` | Server action | Público | Usuario + clave (scrypt) o PIN; bloqueo 5 intentos / 15 min; mismo mensaje si el usuario no existe (P03) | Límite por IP (P05) |
| `logoutAction` | Server action | Staff | Revoca la sesión en la base y borra la cookie (P03) | — |
| `/b/[codigo]` | Página | Staff (cualquier rol) | Sin sesión → 404, exista o no el código; código Crockford de 30 bits validado; no muestra precios ni teléfono (P10) | Límite de intentos por sesión |
| `bagAction` | Server action | Admin, armador | `requireRole()`; la bolsa sale del código validado en la base; el ítem tiene que ser de esa bolsa; reintegro con op_key única; reemplazo solo con consentimiento; control por otra persona; bolsa cerrada no se borra ni reabre (P10/P12) | Foto obligatoria cuando exista P11 |
| `claimAction` (`/pedido/[numero]`) | Server action | Público con número + token | Token en tiempo constante; 24 h desde la entrega; ítem del pedido; monto calculado en el servidor con tope en lo cobrado; aprobación automática con tope y frecuencia (P17) | Foto privada con P11; límite por IP si aparece abuso |
| `resolveClaimAction` | Server action | Admin | `requireAdmin()`; transacción única; rechazo con motivo; reposición una vez; devolución con comprobante único e inmutable (P17) | — |
| `/admin/cierre`, `saveClosingAction` | Página + server action | Admin | `requireAdmin()`; fecha validada con regex; snapshot nuevo por versión, inmutable; métricas sin datos personales (ids de armador solo como `staff:<id>`) | — |
| `/admin/reparto`, `scanAction`, `failAction` | Página + server actions | Admin, repartidor | `requireRole()`; código validado en la base; fecha de hoy del servidor (no del formulario); scans únicos e inmutables; la máquina de estados exige los scans al repartidor; teléfono solo el día y hasta entregar (P16) | Foto en la puerta con P11 |
| `placeOrder` (geo) | Server action | Público | Con zonas cargadas, fuera de zona/ambigua se rechaza en servidor; al geocodificador sale solo calle+altura+localidad (P14) | Proveedor real y sus términos (d06) |
| `acceptPurchaseAction`, `receivePurchaseAction` | Server action | Admin | `requireAdmin()`; solo productos de la lista del día (pedidos confirmados); cantidades, costo y descarte validados; lo aceptado no cambia después de recibir (P13) | Ticket en foto con P11 |
| `saveWeightsAction` | Server action | Admin | Solo corrige pesos de un pedido ya armado; el armado normal pasa por la estación (P12) | — |
| `addOnAction` (`/pedido/[numero]/agregar`) | Server action | Público con token | Padre por número + token; hereda datos desde la base; productId/qty validados; UUID de idempotencia; máximo 3; solo pagado y antes del cierre (P09) | — |
| `adminAddOnAction` | Server action | Admin | `requireAdmin()`; mismas reglas, actor en el evento (P09) | — |
| `payChargeAction` / `reissueChargeAction` | Server action | Admin | `requireAdmin()` y `payCharge` revalida rol; monto exacto, comprobante único, solo versión abierta; asiento compensatorio en la misma transacción (P08) | MP (L1) |
| `noticeAction` | Server action | Admin | `requireAdmin()`; marca el aviso una sola vez y recién ahí abre wa.me con teléfono y texto (P07) | WhatsApp Business (DIF-03, apagado) |
| `transitionAction` | Server action | Staff | `requireRole()`; `transition()` valida tabla, rol, monto, motivo, cierre y vencimiento; el pago pasa por `confirmManualPayment` con comprobante único (P02/P03/P05/P07) | Escaneos de bolsa (P12/P16) |
| `closeDayAction` | Server action | Admin | `requireAdmin()`; cierre manual interino (P02) | Job con secreto de sistema (P05) |
| `createStaffAction` / `setStaffActiveAction` | Server action | Admin | `requireAdmin()`; baja revoca sesiones; nadie se da de baja a sí mismo (P03) | — |
| `setRouteAction` | Server action | Staff | `requireAdmin()` | Rol admin, ruta cerrada no se edita (P15) |
| `saveWeightsAction` | Server action | Admin, armador | `requireRole()`; solo confirmados; ítems del mismo pedido; libro sin borrar (P00/P02) | Por bolsa (P12) |
| `verifyCustomerAction` | Server action | Admin | `requireAdmin()`; el cliente sale del pedido, no del formulario; auditoría con el usuario (P00/P03) | Evidencia de la conversación (CLI-02) |
| `updateProductAction` | Server action | Admin | `requireAdmin()`; precio entero positivo; `audit_log` antes/después (P02/P03) | — |
| `placeOrder` | Server action | Público | Solo productId/qty; UUID de idempotencia + huella del contenido; 5 pedidos por teléfono en 24 h, 20 por IP (hash) por hora, cupo por fecha; cierre validado en el servidor (P05) | Verificación del número (CLI) |
| `GET /pedido/[numero]?t=` | Página | Cliente con link | Número + token de 96 bits | Vencimiento del link (P05) |
| `withdrawalAction` (`/arrepentimiento`) | Server action | Público | Número + teléfono → código de trámite; misma respuesta exista o no el pedido; no cancela nada; 5 por IP (hash) por hora (P06) | — |
| `invoiceAction` | Server action | Admin | `requireAdmin()`; formato validado, único, auditado (P06) | ARCA por web service (DIF-07, apagado) |
| `/admin/incidencias` | Página | Admin | `requireAdmin()`; muestra teléfono solo en el back office (P06) | Resolver reclamos (P17) |
| `/api/jobs/cierre` | Ruta | Cron | `Authorization: Bearer $CRON_SECRET` (mínimo 16 caracteres, comparación en tiempo constante); sin secreto → 404; responde solo conteos (P05) | — |
| `/admin/**` | Páginas | Staff | `requireRole()` en el layout y en cada página: admin todo; armador solo Armado (sin nombres, notas ni plata); repartidor solo Ruta de lo armado (P03). Rol equivocado → 404 | — |
| `/api/futuro/[slug]` | Route handler | Nadie | 404 uniforme; flags apagados, sin handlers (P01) | Cada función, en su propio PR |

## Variables de entorno

| Variable | Secreta | Uso | En producción |
|---|---|---|---|
| `ADMIN_PASSWORD` | Sí | Clave del primer usuario «admin», solo si la tabla de usuarios está vacía (P03) | Obligatoria en el primer arranque (mínimo 10 caracteres). Después se puede borrar |
| `DB_PATH` | No | Archivo SQLite | Solo demo (`/tmp`); Postgres en P04 usará `DATABASE_URL` (secreta) |
| `NEXT_PUBLIC_BRAND` | No | Nombre de la marca | Pública por diseño |
| `NEXT_PUBLIC_WHATSAPP` | No | Número del negocio para los links wa.me | Pública por diseño |
| `FEATURE_DIF_01` … `FEATURE_DIF_10` | No | Flags de funciones diferidas | Sin definir. Encender uno no hace nada sin un handler revisado |

Ningún secreto tiene valor por defecto en producción. Fuera de producción, sin `ADMIN_PASSWORD`, el admin inicial usa `verdu-local-dev`.

## Encabezados (P05)

`next.config.ts` manda en todas las páginas: CSP (`default-src 'self'`, `frame-ancestors 'none'`, `form-action 'self'`,
`object-src 'none'`), `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` y
`Permissions-Policy` sin cámara, micrófono ni ubicación. Se quitó `X-Powered-By`. `script-src` todavía permite
`'unsafe-inline'` (Next.js mete scripts en línea); pasar a nonce queda para cuando entre Mercado Pago (L1), que además
va a necesitar sumar sus dominios.

Variables nuevas: `CRON_SECRET` (job de cierre), `IP_HASH_SALT` (sal del hash de IP), `DAY_CAPACITY` (cupo).

Variables nuevas (P06): `LEGAL_TITULAR`, `LEGAL_CUIT`, `LEGAL_DOMICILIO`, `LEGAL_EMAIL`. No son secretos, pero no se
inventan: las carga Luca cuando el contador confirme quién factura.

Variables nuevas (P07): `SITE_URL` (link del pedido en los avisos), `SURVEY_URL` (opcional, encuesta en el aviso de entrega).
