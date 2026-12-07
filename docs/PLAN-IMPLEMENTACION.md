# Plan de implementación

## Revisión v2 (Claude, 27/11/2026): esta sección manda sobre la numeración de abajo

Luca aprobó el 27/11 seguir con esta versión. El análisis de Codex (§1 a §8, abajo) sigue valiendo como detalle de
cada paso; esta sección cambia **qué pasos hay, en qué orden y qué decisiones ya están tomadas**. El tablero de avance
está en el artifact «Tablero Fase 3» y se actualiza al cerrar cada paso.

### Decisiones aprobadas (27/11)

| # (§7) | Decisión |
|---|---|
| 1 | S1 y S2 del piloto **manuales** (formulario + WhatsApp + planilla). El sistema se construye en paralelo; no se promete abrir la web el 10/12. |
| 3 | Se aprueban las excepciones de §2: staff → `requireRole` primero; cliente → token del pedido; login y checkout → validación + límites; webhook → firma; jobs → secreto de sistema. Sesiones de staff de 12 h, revocables. |
| 4 | Postgres en **Neon**, provisional: backup diario y restauración ensayada antes de usarlo con datos reales. La cuenta la crea Luca. |
| 8 | Caja de **12 kg** hasta la prueba física; bolsa de frío en diciembre. |

Las otras (2, 5, 6, 7, 9, 10, 11, 12) siguen abiertas y bloquean solo el paso que dice la columna «Desbloquea».

### Feedback incorporado

1. **Arreglos urgentes primero (P00).** Dos defectos reales del código actual se corrigen antes de todo, aunque el
   piloto sea manual: (a) `createOrder` usa el saldo y pisa nombre y dirección de un cliente solo porque coincide el
   teléfono; (b) `saveWeights` hace `DELETE` de créditos y marca «armado» un pedido sin pagar.
2. **Menos pasos.** P04+P05 se juntan (async y Postgres en un paso, dos commits); P17+P18 se juntan (reclamos e
   incidencias). El segundo modo de armado (P20) pasa a «después del piloto»: se mide en S3 antes de construirlo.
3. **Lo conversado después del plan entra al plan.** El reajuste cobrable (acordado después del plan) es un paso propio
   (REA). El correo transaccional (Resend) queda como paso condicional, porque falta decidir proveedor y no bloquea.
4. **Legibilidad.** Cada paso cerrado deja en el tablero una línea en castellano llano de qué cambió para el negocio.

### Pasos v2

| v2 | Paso | Era | Tamaño | Tipo |
|---|---|---|---|---|
| P00 | Arreglos urgentes: saldo por teléfono y créditos borrados | — | S | Bloqueante web |
| P01 | Contrato de entrega, trazabilidad, flags y descubrimiento de tests | P01 | S | Bloqueante web |
| P02 | Máquina de estados y libro inmutable | P02 | L | Bloqueante web |
| P03 | Usuarios, sesiones y permisos | P03 | L | Bloqueante web |
| P04 | Datos async + Postgres + restauración | P04+P05 | XL | Bloqueante web |
| P05 | Checkout seguro, vencimientos y cierre | P06 | L | Bloqueante web |
| P06 | Información al cliente y arrepentimiento | P07 | M | Bloqueante web |
| P07 | Pago manual auditable y avisos | P08 | M | Bloqueante web |
| P08 | Reajuste cobrable (REA) | nuevo | M | Bloqueante web |
| P09 | Pedidos agregados | P09 | L | Operación |
| P10 | Bolsas, sugerencias y etiquetas | P10 | L | Operación |
| P11 | Fotos privadas | P11 | M | Operación |
| P12 | Estación de armado por bolsa | P12 | L | Operación |
| P13 | Compra, recepción y merma | P13 | M | Operación |
| P14 | Dirección verificada y zonas | P14 | M | Operación |
| P15 | Ruta sugerida y cierre | P15 | L | Operación |
| P16 | Carga, entrega y fallidos | P16 | L | Operación |
| P17 | Reclamos, devoluciones e incidencias | P17+P18 | L | Operación |
| P18 | Hoy, cierre del día y métricas | P19 | M | Operación |
| P19 | Ensayo del día completo | P22 | M | Bloqueante web |
| L1 | Mercado Pago Checkout Pro | P21 | L | Condicional |
| L2 | Correo transaccional (NOT) | nuevo | M | Condicional |
| L3 | Segundo modo de armado | P20 | M | Después de S3 |

Los IDs de `TRAZABILIDAD.md` no cambian; solo cambia el número de paso que los cubre (usar la columna «Era»).
**Sin Postgres local:** en esta máquina no hay Postgres instalado. P04 se hace contra Neon (rama de prueba) cuando
Luca cree la cuenta, o con un Postgres local si se aprueba instalarlo.

### Correcciones durante la ejecución (27–28/11/2026)

Al implementar aparecieron detalles que el plan no resolvía o resolvía mal. Se corrigieron así; el detalle técnico de
cada uno está en las «Notas de Pxx» de `TRAZABILIDAD.md`.

| Paso v2 | Corrección | Por qué |
|---|---|---|
| P10 | Los huevos se recogen últimos de todo, después de las hojas. La canasta lleva **3 etiquetas** (2 cajas + 1 de frío), no 2. | Van arriba en la última bolsa; la canasta pesa 12,1 kg de ambiente y la caja tope es 12 kg (`calc_cajas.py`). |
| P12 | El paso a «armado» lo registra el **sistema** al cerrar la última bolsa, no el armador. Se sacó la transición provisoria confirmado→armado; la hoja de pesos queda solo para que el admin corrija. | El armador cierra bolsas; el estado del pedido es consecuencia, y así no hay dos caminos para armar. |
| P12 | El muestreo de control (`REVIEW_EVERY`) se lee en cada operación. Una bolsa con productos ya armados no se puede quitar. | Cambiar el muestreo no debía requerir reiniciar; quitar esa bolsa podía perder pesos. |
| P13 | Cada sugerencia de bolsas guarda qué versión de medición usó (`inputs_json`). | Recalibrar no puede cambiar lo que ya se sugirió ni cómo se explica. |
| P14 | No se cargaron zonas ni coordenadas inventadas. Sin `DELIVERY_ZONES` el checkout sigue igual; con zonas, fuera de zona se rechaza en el servidor. Los pedidos viejos quedan «sin verificar». | d06 sigue abierta; inventar polígonos rompe la regla «no inventar datos». |
| P16 | Los scans de carga y entrega los exige la **máquina de estados** (no solo la pantalla). El admin puede hacerlo a mano y queda su actor en el historial. | Si solo lo controlaba la pantalla, el repartidor podía saltearlo con el botón viejo de Ruta. |
| P16 | En Ruta, el teléfono del cliente también desaparece fuera del día del reparto (antes solo al entregar). Reprogramar queda referido al intento fallido. | RUT-11. |
| P17 | El tope por producto descuenta lo que ya se reintegró como faltante en el armado. La reposición lleva **precio 0** y se crea una sola vez por reclamo. | Evita cobrar dos veces el mismo faltante y que un ajuste de peso sobre la reposición genere saldo. |
| P18 | El costo de packaging no se calcula sin `PACKAGING_COST_PER_BAG`. «Minutos por parada» aclara que incluye la entrega. El reemplazo del armador no entra en SUG-03. | No inventar datos; documentar denominadores. |
| Todos | Lo que depende de la foto (FO-§4.2, FO-§4.3, ARM-05, DEV-04, DEV-08) queda **pendiente** aunque el resto esté hecho; la foto se vuelve obligatoria sola al configurar `PHOTO_STORAGE`. | La trazabilidad solo admite hecho/pendiente/diferido: no se marca hecho algo incompleto. |
| P19 | El ensayo está hecho, pero **no autoriza abrir**: FO-§9.0 sigue pendiente hasta P04 (backup restaurado), P11, d06 y la revisión humana d12. | El ensayo es evidencia para la decisión, no la decisión. |

### Propuesta nueva (28/11): asistente que arma el carrito · L4 · condicional

Luca propuso un chat en la tienda. Recomendación: que **arme el carrito** («para 2 personas, una semana, sin
picante») y no que compre: propone productos del catálogo con cantidades, el cliente los ve en su carrito y confirma
como siempre (el sistema sugiere, una persona acepta). Reglas propuestas:

- Herramientas del modelo: solo buscar en el catálogo activo y proponer líneas; precio, stock, mínimos y total los
  calcula el servidor como hoy. El chat no toca checkout, pagos, saldo ni pedidos.
- Al modelo no sale nada personal (ni nombre, ni teléfono, ni dirección); el carrito es anónimo hasta el checkout.
- Límite de mensajes por conexión y tope de gasto diario; si el servicio cae, la tienda funciona igual.
- Se mide: % de carritos del chat que se confirman sin cambios y ticket medio contra el carrito manual (SUG-03).
- **Decisión pendiente (d14):** aprobar el proveedor del modelo y su costo, y si se construye antes o después de S1.
  No bloquea el piloto.

---

## Análisis original de Codex

Fecha: 27/11/2026. Alcance: análisis; no se implementó ni ejecutó la app. Se crearon este archivo y `TRAZABILIDAD.md`. Las propuestas que cambian una regla requieren decisión antes del PR correspondiente.

## 1. Diagnóstico

Se leyeron AGENTS, README, ambos documentos funcionales, las reglas de agentes, checklist, piloto, las seis bibliotecas indicadas, checkout, todas las pantallas/admin actions y los dos archivos de tests. El prompt está en **`../prompts/agentes-flujo-ordenes.md`**, no en `web/prompts/`. También se leyó `../research/operaciones/calc_cajas.py`.

| Área | Ya existe | Parcial o incompatible |
|---|---|---|
| Dinero | Precios desde DB, cantidades por paso, transacción al crear, snapshots de precio, ajuste positivo limitado al 10 %, saldo por suma de filas | `saveWeights()` borra créditos anteriores, no registra actor y marca armado incluso impago. Se aplica saldo por teléfono sin verificar y se pisan datos del cliente. Cancelar no devuelve saldo consumido. |
| Estados | Seis valores en `config.ts`, timestamps de armado/entrega | `setStatus()` permite cualquier salto. Faltan creado, confirmado, en_armado, en_reparto, reprogramado, eventos, cierre y expiración. Compra y armado incluyen todos los no cancelados. |
| Identidad | Número secuencial, token criptográfico de 96 bits; consulta pública exige ambos | Token sin vencimiento, comparación en SQL; QR apunta al id interno `/admin/pedidos/<id>`. Base del QR depende del Host recibido. |
| Staff | Acciones de modificación llaman `requireAdmin()`, cookies httpOnly/SameSite/secure, comparación temporalmente segura | Cookie fija SHA-256 por 30 días, logout solo local, clave compartida, sin roles, bloqueo ni revocación. |
| Operación | Compra redondeada a bultos, hoja de pesos, etiquetas, orden manual de ruta | Bolsas virtuales: 1 ambiente + 1 frío, sin contenido ni persistencia. Paradas inventadas antes de cerrar ruta. Sin scans, fotos obligatorias, calidad ni cierre de ruta. Armado ve nombre/notas y ajustes monetarios. |
| Posventa | Garantía en portada/pedido, crédito de peso | No hay agregados, claims, refunds, reposiciones, suggestions, notifications ni interfaces de proveedores. |
| Persistencia | SQLite/WAL, FK, SQL parametrizado para valores, `migrate()` agrega presentación | No Postgres, backup probado ni auditoría. Migración async afecta consumidores, no solo dos archivos como promete README. `storage='fragil'` existe y la nueva spec solo define frío/ambiente. |
| Validación | Precio entero positivo sí se valida en `updateProduct()` | La checklist B4 está desactualizada en ese punto. Faltan máximos, límites distribuidos e idempotencia; `payment in PAYMENT_METHODS` admite claves heredadas. IDs ajenos de pesos se ignoran en vez de rechazarse. |
| Pruebas | 15 declaraciones de test: 9 de lógica y 6 de circuito; límites horarios UTC y cálculo de saldo | README dice 14. El circuito actual consolida impagos y entrega sin pago/scan: debe cambiar. Sin IDs ni matriz de seguridad/concurrencia. Playwright solo descubre `logic.spec.ts` y `flow.spec.ts`; un archivo nuevo hoy no corre. |

No se corrieron tests: esta sesión es documental; además `npm test` borra/recrea una DB y arranca un servidor. “Existe” no equivale a “hecho” en trazabilidad: falta evidencia con ID y ejecución vigente.

## 2. Contradicciones y huecos: propuestas explícitas

| Tema | Choque o falta | Propuesta para aprobar |
|---|---|---|
| S1/S2 y prepago | Piloto cobra después del armado y permite entrega impaga; FO exige pago antes de confirmar | Mantener S1/S2 manuales, fuera del nuevo motor, sin marcar pagos ficticios. Usar formularios/WhatsApp y registro con alias; el BO actual no tiene alta manual dedicada y no sirve como libro de saldo para ese circuito. Si se exige operarlo en el nuevo BO, hace falta cambiar la spec y reestimar, no agregar una excepción escondida. |
| Orden de pasos | FO §9 pone checkout tarde; checklist bloquea web sin límites; Postgres exige async | Conservar motor antes de operación y roles antes de nuevas pantallas. Adelantar checkout, persistencia y legales antes de apertura pública. Dos PR técnicos separan async de Postgres. |
| Autorización universal | Regla 3 exige `requireRole` en toda action/handler, pero login, checkout, token de cliente y webhook son públicos | Proponer excepción tipada: staff→`requireRole` primero; cliente→token; login/checkout→validación y límites; webhook→firma; jobs→secreto de sistema. No implementar estos endpoints hasta ratificar la interpretación del prompt. Actor nunca viene del formulario. |
| Sesiones | Checklist mínimo 7 días; FO staff operativo 12 h; admin sin plazo | 12 h para todos [supuesto para admin], revocación en logout, hashes scrypt con sal, PIN solo operativo y bloqueo 5 intentos/15 min. Bootstrap admin fuerte; ninguna clave por defecto pública. |
| Migraciones | Checklist sugiere ORM; reglas exigen `migrate()` idempotente y demo abrible | Mantener `migrate()` versionado, transaccional, con inspección de columnas y bloqueo de migración; SQLite local y Postgres productivo tras interfaz. Sin ORM inicialmente. Doble ejecución y apertura de fixture viejo obligatorias. |
| Estados incompletos | Dibujo permite creado→cancelado cliente, tabla solo sistema; reprogramado no tiene salida | Proponer cancelación del creado por token antes de vencer y retorno de crédito reservado; reprogramación crea nuevo intento de entrega vinculado, conserva historial y cobro, vuelve a confirmado mediante transición explícita aprobada, no borra fecha anterior. No activar hasta definir política de mercadería/frío y nuevo envío. |
| Pagos tardíos/cero | Pago concurrente con vencimiento; saldo puede cubrir todo; reposición vale $0 | Serializar por pedido. Pago tardío se registra y pasa a conciliación, no revive cancelado. Total cero por saldo: evento de liquidación interna auditable, sin MP. Reposición autorizada tiene tipo propio y sigue transición explícita. |
| Reintegros | FO dice toda plata en credits; DEV agrega refunds; cancelar con saldo/deuda aplicada no está definido | Libro inmutable con claves de operación; compensaciones, nunca DELETE. Separar reversión de crédito usado, cobro efectivo y deuda anterior. Reservar saldo al crear, liberar al vencer. Reembolso y crédito de la misma parte son excluyentes; tope compartido entre faltantes, ajustes y reclamos, con bloqueo concurrente. |
| Agregados | Estado por orden vs operación por familia; cancelar padre, hijos sin pagar y snapshot de destino indefinidos | Padre/hijos conservan número interno y pago propio, cliente/operación muestran número raíz. Al cierre congelar familia pagada; cancelar hijos impagos. Cancelar padre antes del cierre cancela familia con reintegro individual; cancelar hijo no cancela padre. Transiciones operativas en transacción sobre miembros congelados. |
| Bolsas | Python estima cantidad, no distribuye ítems; fórmula con mínimo 1 vs grupo vacío | Grupo vacío=0 como Python. Estimador reproduce 5 fixtures históricos; no tomar catálogo vivo como fixture. Distribución valida peso y volumen por bolsa, fracciona kg pero no unidades/maples; si no cabe, suma bolsa y registra diferencia. No forzar frágiles a una última bolsa sobrecargada. |
| Catálogo | Python tiene slugs antiguos y fallback 2 L/kg; `fragil` no es temperatura | Guardar clase explícita y fallback documentado, mapear fragil→ambiente + crush=3 conservando snapshots. Separar pruebas históricas de calibración del catálogo actual. |
| Etiquetas y ARM-04 | Armador puede imprimir etiquetas, pero estas llevan nombre/dirección; etiquetas de producto tienen precio | Armador usa etiqueta interna sin contacto/precios; etiqueta de entrega con datos la imprime admin/repartidor. Requiere aprobar dos vistas y permiso de impresión. QR siempre interno y sin PII. Usar origen canónico configurado, no Host arbitrario. |
| Fotos | DEV-04 solo staff vs ARM-05 link al cliente; foto de pedido en piloto vs por bolsa en FO | Reclamo solo staff autorizado; bolsa visible al dueño mediante token específico y vencible, nunca URL pública del objeto. Foto por bolsa en sistema nuevo. Definir retención y supresión, sin guardar ubicación EXIF. |
| Reemplazos y calidad | Sin regla de precio/diferencia ni selector de muestra | Proponer sin recargo y devolver diferencia si vale menos; guardar ítem original y sustituto, jamás editar precio cobrado. Muestreo determinista 1/5 persistido; controlador distinto del armador, no bypass si falta segunda persona. |
| Autoaprobación | DEV-05 genérico vs tabla exige admin para equivocado/faltó entrega | Automatizar solo calidad dentro del tope/frecuencia; demás casos quedan abiertos. Umbral <N cuenta reclamos previos en 30 días, incluido historial de identidad verificada; definir tratamiento de rechazados. |
| Sugerencias | “Nada que mueva plata automático” vs faltantes/cancelación automáticos | Excepción explícita para casos de DEV §2.1 y peso. Registrar propuesta y aceptación aunque sean iguales; aprobación automática usa actor sistema y regla/versionado. |
| Privacidad/URLs | Prohibición general de PII en URL vs wa.me y navegación existente por dirección | Excepción mínima autorizada para teléfono en wa.me al abrir manualmente WhatsApp. Navegar con coordenadas; no mandar nombre, token de pedido ni dirección en texto. Registrar esta salida en política. |
| DIF apagados | Flags obligatorios pero funciones no se construyen | Registro de flags y rutas reservadas con guard 404; falso del proveedor en tests permite probar el guard habilitado sin implementar función. Los ganchos manuales siguen activos. Nunca activar por cambiar solo una variable. |
| Metas/calendario | FO <6 min y errores <2 %; piloto ≤12 min y metas escalonadas; S4 miércoles | Reportar ambas metas con contexto, no reemplazarlas. Fechas excepcionales y cupo duro configurables antes de apertura; no cambiar jueves globalmente. Reconfirmar calendario completo si S1 se mueve al 10/12. |
| Documentación vs ley | Textos legales son checklist de 26/11, no dictamen vigente | Obtener textos y criterio del profesional, incluido arrepentimiento/perecederos, IVA, retención y transferencias internacionales. El plan no valida vigencia normativa ni inventa CUIT/titular/domicilio. |

## 3. Convenciones de ejecución y seguridad

Un paso = una rama, una sesión de agente y un PR revisable. Sin merge, push ni deploy automático. Antes de escribir Next, leer las guías instaladas relevantes en `node_modules/next/dist/docs/` (autenticación, mutaciones, cookies, route handlers, cache); no usar APIs recordadas. Cada PR termina con typecheck, tests, trazabilidad y revisión humana de dinero/sesiones/permisos. Si :3200 está activo, identificarlo y coordinar su parada antes de tests; no matar procesos ajenos.

Las migraciones de cada paso van en `src/lib/db.ts:migrate()` (o helpers llamados solo desde ahí), con versión, FK/UNIQUE/CHECK, defaults seguros y dos ejecuciones verificadas. A partir de P05 se prueban ambos dialectos y Postgres real aislado; jamás DB productiva. Toda escritura multitabla es transaccional; las llamadas externas quedan fuera de la transacción usando intención durable y reconciliación. SQL parametrizado, secretos solo entorno y error de arranque si falta uno requerido por una integración activa. Tokens/códigos/sesiones criptográficos; comparación de secretos con `timingSafeEqual`. Actor sistema identificado, sin staff ficticio.

**Tests por ID:** en cada paso, los IDs enumerados se expanden a nombres literales `test("<ID> permite <caso>", ...)` y `test("<ID> rechaza <caso>", ...)`. Las columnas/campos “Tests +/−” indican el par mínimo a desarrollar por ID, no un único test genérico para toda la fila. Para requisitos de estructura/medición, “rechaza” prueba un dato, acceso o cálculo inválido. `FO-§6.1` a `.14` corresponden exactamente a las 14 reglas numeradas; las otras secciones simples usan `.0` (mapa en trazabilidad). Las reglas del prompt 1–13 se comprueban dentro de esos IDs y P01/P22, no se pierden porque FO tenga 14.

## 4. Pasos propuestos

**B-W:** bloqueante directo o dependencia para tomar pedidos por web. **B-L:** evidencia necesaria para piloto manual/local. **O:** necesario para operar íntegramente las specs nuevas; puede ir después de S1/S2 manuales. **D:** mejora posterior, no es una función DIF. Tamaños y horas son [supuesto]: S=2 h, M=4 h, L=6 h de trabajo efectivo, revisión incluida; L es una sesión larga.

### P01 — Contrato de entrega y trazabilidad · S · B-W

- IDs: DIF-A, DIF-B, DIF-C, FO-§9.0. Implementar script diseñado en TRAZABILIDAD, registro de flags off y guards para rutas futuras, inventario de endpoints/actores y de secretos. Ratificar excepciones de §2.
- Archivos: `scripts/trazabilidad.mjs`, `package.json`, `playwright.config.ts`, `src/lib/features.ts`, `tests/trazabilidad.spec.ts`, `tests/features.spec.ts`, docs. Migración: ninguna.
- Tests +/−: ID con par ejecutado / ID desconocido, comentario o test omitido no cuenta; flag off da 404 sin invocar proveedor / guard habilitado con handler falso. Cambiar descubrimiento para todos los nuevos specs; no romper exclusión entre lógica y browser.
- Depende: decisiones de autorización. Riesgo: confundir cobertura textual con cumplimiento; usar reporte de ejecución. Dependencias/servicios: ninguno.

### P02 — Máquina de estados y libro inmutable · L · B-W

- IDs: FO-§1.0, FO-§6.3, FO-§6.4, FO-§6.11, FO-§8.0; gancho DIF-01.
- Archivos: `lib/{config,types,data,db,logic}.ts`, nuevo `lib/orders.ts`, actions y controles existentes de admin, `tests/states.spec.ts`, `tests/ledger.spec.ts`.
- Migración: renombrar pendiente_pago→creado, eventos/audit, actor y clave de operación en credits; preservar histórico con actor legado explícito, sin inventar scans. Defaults nuevos y snapshot de estado legado. Quitar escrituras directas y DELETE de créditos; no habilitar flujos aún sin sus precondiciones.
- Tests +/−: tabla completa de aristas válidas con actor/precondiciones / todas las demás aristas, motivo vacío y actor falso; rollback evento+estado; guardar/repetir ajuste no duplica, compensación conserva historial. Guards de bolsa/carga con fixtures hasta P12/P16. Revocar atajos de la UI actual.
- Depende: P01. Riesgos: pedidos históricos armados sin evidencia no se certifican como nuevo circuito; conciliación explícita. Sin servicios nuevos.

### P03 — Usuarios, sesiones y permisos · L · B-W

- IDs: FO-§6.8, FO-§6.9, FO-§6.10, FO-§6.12, FO-§6.14, ARM-04 (base), RUT-11 (base).
- Archivos: `lib/auth.ts`, `lib/db.ts`, `admin/{actions,login/page}.tsx` (actions es `.ts`), layout y páginas existentes; `tests/auth.spec.ts`.
- Migración: staff con identificador de login UNIQUE, sessions con hash de secreto, vencimiento/revocación, intentos y locks; actor staff en auditoría. Bootstrap controlado, invalidar cookie antigua. Sin pantalla nueva de negocio.
- Tests +/−: admin cambia precio y operativo accede a su tarea / repartidor no ve precios, armador no recibe PII ni dinero en HTML/payload, sesión vencida/revocada/inactivo, cookie fija vieja, 6.º intento bloqueado; PIN correcto tras 15 min. Pertenencia y fecha equivocadas→404.
- Depende: P02. Riesgo: layout `requireAdmin` debe admitir staff pero autorizar cada hoja/action; sanitizar notas libres. `crypto.scrypt` nativo, sin proveedor de identidad.

### P04 — Acceso a datos asíncrono · M · B-W

- IDs: FO-§8.0, FO-§6.1.
- Archivos: `lib/{db,data}.ts`, interfaz de repositorio y adaptador SQLite; consumidores en app/components/seed que llamen datos; `tests/persistence.spec.ts`.
- Migración: ninguna nueva; mantener `migrate()`. Convertir contrato y consumidores a async conservando semántica y transacciones SQLite, sin promesas dentro de una transacción síncrona que cierre antes.
- Tests +/−: circuito SQLite conservado / fallo intermedio revierte pedido, ítems y crédito. Depende P03. Riesgo: alcance real mayor al prometido en README. Sin servicio/dependencia.

### P05 — Postgres, traslado y restauración · L · B-W; F1 también B-L

- IDs: FO-§8.0, FO-§6.13, FO-§6.14.
- Archivos: `lib/db.ts`, adaptador Postgres, migrador/importador en `scripts/`, configuración test y entorno documentado; `tests/postgres.spec.ts`.
- Migración: esquema equivalente, índices, `INSERT RETURNING`, secuencias luego de importar IDs, timestamps UTC, bloqueo de migración. Importación repetible y conciliada por conteos/totales, no seed automático sobre negocio. Mantener apertura de DB SQLite demo sin escribirla durante pruebas.
- Tests +/−: dos pedidos simultáneos tienen números distintos y crédito no se gasta dos veces / fallo revierte todo; migrar dos veces sin duplicar; backup restaurado conserva FK, pagos y totales / backup incompleto se rechaza. Ensayo sobre copia. Incluir procedimiento de backup SQLite consistente vía backup API, no copiar solo `.db` con WAL abierto.
- Depende P04 y proveedor. Riesgos: conexiones serverless, carreras, precisión monetaria, logs con PII. Agrega driver `pg` y tipos, por transacciones convencionales; alternativa driver del proveedor. Neon provisional frente a Supabase; salen todos los datos persistidos, TLS y `DATABASE_URL` servidor. Backup diario + restauración ensayada, PITR según plan contratado.

### P06 — Checkout seguro, vencimientos y cierre · L · B-W

- IDs: FO-§5.0, FO-§6.1, FO-§6.5, FO-§6.6, FO-§6.12, FO-§1.0.
- Archivos: checkout/actions, CheckoutForm, pedido/[numero], `lib/{data,logic,config,db}.ts`, `lib/jobs.ts`, handler protegido de jobs; `tests/checkout.spec.ts`, `tests/cutoff.spec.ts`.
- Migración: UUID UNIQUE nullable para legado; hash de payload y comprobante de reintento, substitution default reintegrar; rate_limits, reservas de saldo, expires_at, delivery_days con cupos/excepciones. Cierre idempotente y expiración min(creación+2 h,cierre); Compra solo confirmados y sucesores operativos.
- Tests +/−: mismo UUID+payload devuelve mismo pedido / UUID con otro payload o visitante no revela token; 5 teléfono/día y 20 IP/h vs excedentes concurrentes; precio adulterado ignorado, cantidades/IDs inválidos rechazados; 20:59 sí/21:00 no en servidor UTC. Saldo con capacidad de cliente verificada / teléfono solo no consume ni cambia perfil. Cupo último concurrente y miércoles excepcional. Agregar headers de seguridad/CSP compatibles con proveedores aprobados y referrer-policy sin filtrar tokens; vencimiento del link a 30 días de entregado [propuesta de checklist B8].
- Depende P05. Riesgos: IP confiable solo desde proxy validado; rate-limit en DB atómico, no memoria. Scheduler de hosting invoca job con secreto (sin PII); alternativa tarea manual admin que invoca mismo job. Revalidar expiración en cada operación aun si scheduler falla. No OTP externo inicial: link privado verificado/manual por admin; pedido anónimo sin crédito hasta verificar.

### P07 — Información al cliente y arrepentimiento · M · B-W; C1/C3/D4 B-L

- IDs: FO-§5.0, DEV-01 (tipo arrepentimiento), DIF-07 (gancho).
- Archivos: nuevas `/privacidad`, `/terminos`, `/arrepentimiento`, footer/checkout, `lib/db.ts`; `tests/legal.spec.ts`.
- Migración: versión/fecha de consentimiento, invoice_number, claims mínima compatible con P17 y código de trámite UNIQUE. Botón sin login genera trámite, no revela ni cancela pedido solo por teléfono.
- Tests +/−: enlaces, texto aprobado y trámite válido / petición abusiva limitada y sin filtración de existencia; no confirmar sin consentimiento requerido. Precio final y titular de cobro claros antes de pagar; factura manual por venta registrada.
- Depende P03/P06 y textos/datos del responsable. Riesgo: aprobación profesional externa no se reemplaza con test. Sin servicio; factura ARCA manual, su integración permanece apagada.

### P08 — Pago manual auditable y avisos · M · B-W

- IDs: FO-§1.0, FO-§6.3, DIF-03, DIF-09 (solo ganchos), DEV-10 (infraestructura).
- Archivos: `lib/{payments,notifier,db}.ts`, detalle admin y bandeja de avisos; `tests/manual-payments.spec.ts`, `tests/notifications.spec.ts`.
- Migración: payments (provider_payment_id UNIQUE), notifications con clave de evento/estado/actor y comprobante manual privado referenciado; intención de notificación en misma transacción que evento.
- Tests +/−: admin confirma monto exacto una vez / armador, monto distinto, replay o pago vencido no confirma; Notifier manual produce texto+botón / no envía automáticamente ni duplica por reintento. Pedido, armado, aprobación y entrega generan mensajes; entrega incluye encuesta si configurada.
- Depende P03/P05/P06; comprobantes usan P11 al habilitar adjuntos. Sin API nueva: WhatsApp se abre por acción humana y recibe teléfono/texto mínimo; alternativa copiar mensaje. Reconciliación de cobros pendientes y aviso al negocio visibles; no prometer envío automático.

### P09 — Agregados y unidad operativa familiar · L · O

- IDs: AGR-01 a AGR-07, FO-§6.4.
- Archivos: `lib/{orders,data,logic,db}.ts`, pedido/[numero]/agregar, detalle admin; `tests/aggregates.spec.ts`.
- Migración: parent_id FK, índice, tipo de orden, familia/snapshot congelado y pertenencia. Validar un solo nivel y máximo 3 [supuesto] bajo lock del padre; hijo hereda datos desde DB y paga aparte.
- Tests +/− por AGR: botón pagado antes de cierre / resto no; hereda / adulteración; sin envío / total cliente; tres / cuarto o nieto; familia única / hijo impago excluido; admin crea con actor / operativo no; cancela hijo/reintegra una vez / después del cierre no. Prueba concurrente cancelación/pago/cierre.
- Depende P02/P03/P06/P08. Riesgo: no contar hijos dos veces en métricas/compra y no duplicar envío ni saldo. Sin externos.

### P10 — Bolsas persistidas, sugerencias y etiquetas · L · O

- IDs: FO-§2.0, FO-§3.1, FO-§3.2, FO-§3.3, FO-§6.7, SUG-01, SUG-02 (bolsas), ARM-02 (modelo).
- Archivos: `lib/{logic,db,types}.ts`, `lib/bags.ts`, etiquetas, `/b/[codigo]`; `tests/bags.spec.ts`, `tests/labels.spec.ts`.
- Migración: products litros/clase/crush/pick_order, bags y bag_items (cantidad asignada, estado/peso por asignación), suggestions, versión/config de contenedores y costos. En confirmación crear una única distribución de familia, atómica e idempotente; reintentar colisión de código UNIQUE.
- Tests +/−: cinco casos históricos (cajas/frío 2/1,2/1,3/1,1/1,2/0) / grupo vacío sin bolsa, capacidad por kg/L, indivisibles, suma de asignaciones y frío separados; QR con sesión / 404 sin sesión o ID ajeno; antes del cierre zona/ventana / ninguna parada ficticia; contenido 10 líneas + resto, sin teléfono/monto. Aceptación idéntica se registra; cambio de bolsas no pierde ítems.
- Depende P03/P09. Riesgos: 30 bits requieren protección contra enumeración incluso con sesión; 40 mm + contenido puede no entrar en 100×60 mm, prueba de impresión y decisión de tamaño. `qrcode` ya instalado, ningún servicio nuevo.

### P11 — Fotos privadas y permisos por propósito · M · O

- IDs: DEV-04, ARM-05 (infraestructura), FO-§6.7, DIF-10 (gancho).
- Archivos: `lib/{photos,db}.ts`, adaptador storage, handlers upload/lectura, `tests/photos.spec.ts`.
- Migración: photos con objeto privado, propósito, pedido/bolsa/productos/fecha, propietario, estado validado, hash de token/expiración. Sin nombres/teléfonos en claves.
- Tests +/−: jpg/png/heic ≤8 MB validado por contenido / MIME falso, archivo mayor, objeto de otro pedido, token vencido, anónimo; foto de bolsa dueño sí / foto de reclamo solo staff; EXIF removido, sin cache compartida. Subida a staging, validar y asociar; limpieza de huérfanos tras fallos.
- Depende P03/P05. Riesgos: límite de request de hosting, HEIC/decodificación y permisos de descarga; probar subida privada directa con autorización acotada y verificación servidor antes de usar. `@vercel/blob` provisional y librería de imagen solo si hace falta validar/limpiar formatos (justificar compatibilidad en PR); alternativa storage privado S3/Supabase. Salen fotos/metadata mínima, secreto servidor, fake en tests.

### P12 — Estación por bolsa, faltantes y control · L · O

- IDs: FO-§4.2, ARM-01 (modo pedido), ARM-02, ARM-03, ARM-04, ARM-05, FO-§6.3, FO-§6.12, SUG-02 (reemplazos), DIF-08 (gancho).
- Archivos: armado, `/b/[codigo]`, `lib/{packing,logic,db}.ts`, admin.css; `tests/packing.spec.ts`.
- Migración: estado de asignación/ítem, sustituciones, peso por bag_item, revisiones de calidad, sample asignado, actor/inicio/cierre; modo diario; extra/motivo bolsa. Bloqueo por bolsa/familia.
- Tests +/−: scan inicia, peso/unidad resuelto, revisión ajena y foto cierran / pendiente, falta foto, autocontrol, ID cruzado, sesión revocada no; último cierre transiciona y ajusta una vez / dos armadores concurrentes no duplican. Faltante acredita una vez / no doble crédito por peso; sustitución solo con consentimiento y aceptación registrada. Agregar/quitar bolsa abierta conserva cantidades; cerrada no se borra. Input manual acepta peso / valor inválido no.
- Depende P02/P09/P10/P11. Riesgo: suma de pesos de ítem partido y doble devolución. Sin nuevo servicio. Mobile first, targets ≥48 px, una mano/guantes.

### P13 — Compra aceptada, recepción y merma · M · O

- IDs: FO-§4.1 (Compra), FO-§7.1, SUG-01, SUG-02 (compra).
- Archivos: compras, productos, `lib/{purchases,db}.ts`; `tests/purchases.spec.ts`.
- Migración: compras/recepciones por día-producto-proveedor, kg/costo/ticket/sobrante/descarte, mediciones de volumen/recipiente y versiones; sugerencia separada de aceptado.
- Tests +/−: editar y aceptar bultos, recibir cantidades/costos reales / impagos excluidos, armador sin permiso, sobrante imposible; calibración conserva versión usada por pedidos existentes / no cambia estimaciones históricas. Capturar 25 productos, comparar después de 30 pedidos como protocolo, sin inventar mediciones.
- Depende P03/P09/P10. Riesgo: merma física vs sobrante teórico, unidades y costo de embalaje ausente. Comprador usa rol admin por ahora. Sin externos; ticket usa P11.

### P14 — Dirección verificada y zonas · M · O; antes de abrir a redes

- IDs: RUT-01, RUT-02, FO-§6.7, DIF-B.
- Archivos: `lib/{geocoder,config,db}.ts`, checkout y pin; `tests/geocoding.spec.ts`.
- Migración: lat/lng, origen/fecha de geocodificación, dirección normalizada, confirmación de pin y versión del polígono; fuera de zona se rechaza en servidor. Datos históricos pasan por revisión, no coordenadas inventadas.
- Tests +/−: dirección resuelta/pin confirmado dentro / ambigua, fuera, coordenada adulterada y servicio caído no confirman; reintento no geocodifica otra vez una dirección igual. Cambio de dirección invalida pin.
- Depende P06 y polígonos/proveedor. Riesgo: términos de almacenamiento y disponibilidad. USIG candidato mediante fetch y fake; sale solo calle/altura/localidad, nunca piso/depto, nombre/teléfono. Alternativa Google sujeta a resolver licencias y mapa; ver §6. Mapa/pin no opcional en checkout; proveedor de tiles también requiere decisión contractual.

### P15 — Ruta sugerida y cierre manual · L · O

- IDs: RUT-03 a RUT-09, SUG-01, SUG-02 (ruta), DIF-01, DIF-04, DIF-05 (ganchos).
- Archivos: `lib/{routing,travel-times,db}.ts`, ruta y configuración diaria; `tests/routing.spec.ts`.
- Migración: routes, stops con ETA sugerida/aceptada, versión/config, capacidad y repartidor asignado; accepted_by/closed_at, stop único por ruta. Guardar ambas propuestas y asignar paradas al cerrar bajo lock.
- Tests +/−: ventanas, espera si llega temprano, NN+2-opt solo si factible; alerta de tardanza y corte por kg/pedidos / no segundo viaje automático ni reordenamiento tras cierre; modo manual acepta y recalcula / pedido ajeno o duplicado no. Ceros/empates/25 paradas y ausencia de coordenadas explicitada.
- Depende P09/P10/P14. Riesgo: línea recta no es tránsito; parámetros 1,4/18/5/12/160 son supuestos documentados. TravelTimes local sin datos salientes ni SDK; tráfico sigue apagado. Guardar ETA no la publica al cliente.

### P16 — Carga, entrega, fallidos y reprogramación · L · O

- IDs: FO-§4.3, RUT-10, RUT-11, FO-§1.0, DIF-01, DIF-02, DIF-09 (ganchos).
- Archivos: nuevo reparto móvil, `lib/{delivery,db}.ts`, incidencias de entrega; `tests/delivery.spec.ts`.
- Migración: intentos de entrega/scans con actor/hora, entrega-foto, motivo de fallo y reprogramación con referencia al intento previo. No columnas GPS.
- Tests +/−: todas las bolsas cargadas→en_reparto, una bolsa+foto→entregado / falta bolsa, foto, rol, día/ruta o motivo no; scan repetido no duplica; teléfono disponible en ruta del día / desaparece del payload al entregar o terminar día. Navegar envía solo coordenadas. Reprogramación admin / operativo no.
- Depende P02/P03/P11/P12/P15/P08 y decisión de reprogramación. Riesgo: mala conectividad; no afirmar entrega offline sin confirmación del servidor. Registrar por manual auditado si el código se tipea; no omitir evidencia. Sin API GPS/maps: enlaces externos solo al pulsar.

### P17 — Motor de reclamos y devolución manual · L · O

- IDs: DEV-01, DEV-02, DEV-03, DEV-05, DEV-06, DEV-07, DIF-06 (gancho).
- Archivos: `lib/{claims,refunds,logic,db}.ts`, acciones del link público; `tests/claims.spec.ts`.
- Migración: completar claims, refunds con provider_refund_id UNIQUE y clave interna manual UNIQUE, reservas/resoluciones, reposición vinculada, libro por ítem. No API de reembolso MP.
- Tests +/−: calidad en plazo con foto y tope → saldo atómico / 24 h vencidas, token ajeno, monto/qty falsos, doble reclamo concurrente o otro caso no autoaprueban; admin registra transferencia/comprobante / otro rol no; reposición $0 una vez / repetición no duplica. Fallo revierte crédito+claim; devolución considera anteriores faltantes/ajustes/cancelaciones.
- Depende P02/P06/P08/P11/P16. Riesgos: moneda entera/redondeo y reparto de saldo usado por ítem, negocio debe aprobar regla; N/X configurables en DB. Reposición va a próxima fecha con cupo confirmado, transición aprobada explícita. Sin nuevos servicios.

### P18 — Incidencias y atención al cliente · M · O

- IDs: DEV-03, DEV-04, DEV-08, DEV-10, FO-§4.1 (Incidencias).
- Archivos: admin/incidencias, pedido/[numero]/reclamo, `lib/notifier.ts`; `tests/incidents.spec.ts`.
- Migración: solo índices de búsqueda/estado si necesarios en migrate.
- Tests +/−: admin ve historial/foto, aprueba/rechaza con motivo y genera mensaje manual / motivo vacío, rol equivocado, sesión vencida, token ajeno no; cliente carga calidad / interfaz oculta y servidor rechaza fuera de 24 h. Arrepentimiento sigue canal separado sin límite artificial de calidad.
- Depende P03/P08/P11/P17. Riesgo: mensajes quedan pendientes de envío humano; mostrar estado real. Sin servicios nuevos.

### P19 — Hoy, cierre y calibración · M · O

- IDs: FO-§4.1 (Hoy/Cierre), FO-§7.1, FO-§7.2, DEV-09, SUG-03.
- Archivos: admin/Hoy y cierre, Compra alertas, `lib/{metrics,db}.ts`; `tests/metrics.spec.ts`.
- Migración: snapshot/versionado de cierre, costos y observaciones faltantes; no inventar valores cuando faltan tickets/pesos.
- Tests +/−: datasets conocidos verifican cada fórmula de FO §7.2, reclamos por producto/armador y 2 en semana alerta / denominador cero, hijos duplicados, dato ausente o proveedor ajeno no falsean resultado. Métricas de sugerencias comparan incluso aceptaciones iguales, corrección >30 % alerta sin cambiar config sola.
- Depende P13/P15/P16/P18. Riesgo: contar familias vs pagos, unidades vs kg; documentar denominadores, minutos entre entregas no equivalen a viaje puro. Sin externos.

### P20 — Segundo modo de armado · M · D, para evaluar en S3

- IDs: ARM-01, ARM-02, ARM-03, ARM-04, ARM-05.
- Archivos: selector diario/armado por producto, `lib/packing.ts`; `tests/packing-product.spec.ts`.
- Migración: ampliar modo diario si no quedó en P12, sin duplicar estado de ítems.
- Tests +/−: misma cantidad/peso y cierre en ambos modos / cambiar modo no duplica ajustes ni permite saltar foto/revisión. Permisos y privacidad idénticos; rechazar cambio concurrente ambiguo.
- Depende P12. Riesgo: dos vistas deben escribir las mismas asignaciones. Sin nuevo servicio. No es DIF: se construye en otra sesión y se mide antes de elegirlo por defecto.

### P21 — Mercado Pago Checkout Pro · L · B-W solo si se cobra integrado

- IDs: FO-§6.2, FO-§6.3, FO-§1.0, DIF-B; DIF-06 continúa apagado.
- Archivos: `lib/payments.ts`, adaptador MP, checkout, `/api/payments/webhook`, conciliador; `tests/payments.spec.ts`.
- Migración: intents/preferences únicas, pago/ref/reconciliación, outbox/reintentos e índices. UNIQUE provider_payment_id y validación de cuenta receptora, estado aprobado, moneda, monto y referencia.
- Tests +/−: firma válida + pago consultado exacto→pagado una vez / firma inválida, moneda/monto/ref/cuenta distintos, API fallida, duplicado, eventos fuera de orden y pago después de cancelación no reviven pedido. Carrera con cierre y cancelación, retorno del browser nunca marca pagado.
- Depende P02/P05/P06/P08 y cuenta del titular. Riesgo: no hay transacción distribuida; reconciliar timeout de preferencia/pago sin doble operación. Interfaz propia + fetch, sin SDK obligatorio; salen referencia opaca, moneda, monto e ítems mínimos, no dirección/teléfono del negocio salvo exigencia documentada del proveedor. Secretos entorno; fake local. Alternativa transferencia manual P08. Revisar documentación oficial y firma vigente en esta sesión futura; no se validó contrato MP en este análisis.

### P22 — Ensayo completo y autorización de apertura · M · B-W

- IDs: FO-§9.0 y regresión de todos los IDs implementados; DIF-A/B/C.
- Archivos: `tests/day.spec.ts`, fixtures, scripts de checks y docs operativas. Migración: ninguna.
- Tests +/−: 5 familias (una con agregado)→pago→cierre→compra→faltante al armar→ruta aceptada→carga→4 entregas+1 fallida→reclamo con foto→métricas; repetir requests no duplica dinero ni eventos. Matriz de las 13 reglas del prompt: permisos, relaciones, SQL parametrizado, secretos, aleatoriedad, límites, montos y transacciones. DIF off: rutas 404 y cero llamadas externas; pruebas de backup restaurado y concurrencia contra Postgres.
- Depende: P01–P19 para circuito completo, P21 si se ofrece MP integrado; P20 no bloquea modo pedido. Antes de apertura limitada sin operación digital completa, ejecutar variante manual aprobada y documentar qué sigue operándose afuera; no marcar specs faltantes como hechas.
- Riesgos: G1/G3 y otros requisitos físicos no los resuelve software. Monitoreo mínimo con herramientas del hosting, healthcheck sin PII y alerta operativa de miércoles 20 h; verificar términos antes de agregar Sentry/Resend, no incluidos. No despliega: entrega evidencia para decisión humana.

## 5. Orden, bloqueantes y calendario

Orden base: **P01→P02→P03→P04→P05→P06→P07→P08→P09→P10→P11→P12→P13→P14→P15→P16→P17→P18→P19→P20→P21→P22**. P11 puede adelantarse después de P05; P14 después de P06; P20/P21 no bloquean el piloto manual. No hay trabajo de agentes en paralelo asumido. Postgres precede MP; roles preceden nuevas pantallas; transition precede armado/reparto/reclamos. FO §9 se descompone en PRs, no se omite.

| Gate checklist | Pasos/evidencia | ¿Cuándo bloquea? |
|---|---|---|
| A1/A2 persistencia/concurrencia, F1 backup | P04/P05 + restauración y P22 | Web pública; backup local también manual |
| B1/B2/B3 clave, revocación, límites | P03/P06 y dependencias P01/P02/P04/P05 | Web pública |
| C1/D1/D3 información, D2 arrepentimiento | P07 + revisión profesional | Web pública; C1 y minimización C3 también manual |
| E1 cobro claro, D4 factura | P07/P08; P21 solo para cobro integrado | Web pública; factura también manual |
| C2/C3 registro/acceso/supresión | Decisión profesional, P03/P07, procedimiento de anonimización compatible con conservación fiscal | Manual según excepción C1–C3; antes de desconocidos |
| A3/B4/B5/B6/E2/F5 | P06: identidad, topes, convenio cerrado, cierre UTC; headers en esa sesión | Antes de desconocidos; se adelanta por seguridad |
| F2/F3/F4, D5/D6 | P08/P22 y datos de negocio, política y balanza aprobada | Antes de desconocidos |
| Prueba funcional completa | P09–P19/P22 | Operación digital completa; no requisito técnico de S1/S2 manual |

B-W directo: **P01–P08 y P22**; P21 condicional. Para abrir con las dos especificaciones completas, agregar **P09–P19**. P20 puede esperar a S3. Los DIF solo dejan ganchos, nunca se construyen aquí. Checklist A4 se satisface con migrate versionado en vez de ORM (decisión); B7 auditoría P02/P03, B8 expiración de link propuesta P06; C4 revisión profesional; D7 enlace sujeto a aprobación P07; F6 analítica después del piloto (sin dependencia nueva), F7 ensayo de preview en P22 con aprobación de despliegue separada.

**Piloto manual recomendado:** no necesita terminar esos PRs. Antes de cobrar: C1–C3, D4 y F1 con evidencia humana (privacidad en formulario, alias/acceso restringido, revisión C2, factura y backup local restaurado), y G1–G9 del piloto. No exponer el BO local. No usar el flujo legacy de saldo/pagos para fingir prepago. El respaldo y la revisión de textos pueden hacerse operativamente sin esperar P05/P07; esos PRs los institucionalizan. El martes 1/12, si falta G1 o G3, S1 pasa al 10/12. Además G2/G6/G7 siguen siendo condiciones de preparación.

**Estimación:** 22 PRs: 1 S, 10 M y 11 L = **108 h efectivas [supuesto]**, más 20 % de reserva ≈ **130 h [supuesto]**. No incluye espera de contador/abogado, proveedor, insumos ni validaciones físicas. No representa una promesa de fecha; si una sesión excede su tamaño, separar el alcance antes de empezar.

Capacidad [supuesto]: una persona/agente con **6 h útiles por día de lunes a viernes**, desde 27/11, sin fines de semana ni paralelismo; reservar 20 % de capacidad. Para entrega del jueves hay que terminar antes del cierre del miércoles, no trabajar hasta la mañana del reparto.

| Fecha objetivo | Días disponibles | Capacidad bruta / con reserva | Pasos completos en orden base |
|---|---:|---:|---|
| Jueves 3/12; corte miércoles 2/12 | 4 | 24 h / 19,2 h | **4: P01–P04 (18 h)**. Sin reserva entrarían 5 (24 h). |
| Jueves 10/12; corte miércoles 9/12 | 9 | 54 h / 43,2 h | **8: P01–P08 (38 h)**. Sin reserva entrarían 11 (54 h). |

No se asume disponibilidad el 8/12: la tabla es capacidad laboral teórica, no calendario de feriados confirmado. Si ese día no se trabaja, quedan 48 h brutas/38,4 h con reserva: siguen entrando 8 pasos por poco. Ninguna fecha alcanza para la operación digital completa ni P22 en orden base. No habilitar web solo por llegar a P08: falta el ensayo y las decisiones. Recomendación: S1/S2 manual, preparar sistema sin prometer apertura para el 10/12.

## 6. Proveedores: revisión y datos salientes

Revisión web realizada **27/11/2026**, sin crear cuentas ni probar con direcciones reales. No se cotiza un total mensual sin volumen de imágenes, retención, egreso y plan aprobado.

| Opción | Evidencia y recomendación provisional | Pendiente / alternativa |
|---|---|---|
| USIG | Se localizaron catálogo y normalizador oficiales; apertura directa falló (timeout/error). Candidato preferido para CABA por ajuste local, vía Geocoder. [Catálogo](https://usig.buenosaires.gob.ar/) y [normalizador](https://servicios.usig.buenosaires.gob.ar/normalizar/). | **No se pudieron verificar términos, cuotas, SLA, precio ni permiso de conservación**. No afirmar que es gratis/ilimitado. P14 debe resolver esto y proveedor del pin antes de producción. |
| Google Geocoding | Políticas restringen conservación y exigen atribución/mapa compatible; guardar coordenadas indefinidamente “una vez” necesita resolver contrato. [Políticas](https://developers.google.com/maps/documentation/geocoding/policies). Se abrió [tarifario](https://developers.google.com/maps/billing-and-pricing/pricing), por SKU/uso. | No hay cotización cerrada ni se validó excepción contractual de lat/lng. Alternativa a USIG solo tras revisión. Dirección sin piso/nombre/teléfono; tiles reciben viewport/IP si se usan. |
| Neon Postgres | Candidato para DB por separar persistencia de auth existente. Documenta restauración a un punto anterior: [restore](https://neon.com/docs/postgres/backup-restore/branch-restore). [Precios](https://neon.com/pricing) consultados; plan por uso, no garantía de costo fijo. | Confirmar región, retención/PITR del plan, contrato y presupuesto; ensayar restauración. Alternativa Supabase, cuyos precios/términos no se revisaron. Ambos reciben PII y libro financiero; requiere política adecuada. |
| Blob privado | Lecturas/escrituras requieren autenticación según [documentación](https://vercel.com/docs/vercel-blob/private-storage); preferencia provisional por hosting existente. Se consultó [uso y precios](https://vercel.com/docs/vercel-blob/usage-and-pricing). | Validar límites de upload, compatibilidad HEIC, región, egreso y retención. Alternativa S3/Supabase privado no cotizada. No tratar URL difícil de adivinar como permiso. |
| Matriz de tiempos | Cálculo local RUT-06, sin tarifa ni salida de datos. | OSRM/Google Routes no se integran ni cotizan ahora; DIF-04 apagado. |

Cada integración tendrá interfaz propia, falso en tests, timeout/reintentos controlados y secreto solo servidor. No añadir WAF/Upstash/Clerk/Auth.js/Resend por defecto: límites DB, scrypt y Notifier manual cubren la primera versión. Si el volumen exige otro servicio, otro PR documenta necesidad, salida de datos y costo.

## 7. Decisiones necesarias (lista cerrada)

| # | Decisión | Recomendación | Desbloquea |
|---|---|---|---|
| 1 | S1/S2 manuales vs nuevo sistema y modalidad de cobro | Manuales como piloto; no adulterar estados. Confirmar 3/12 o 10/12 según G1/G3 y disponibilidad real. | Calendario completo |
| 2 | Quién factura/cobra; CUIT, domicilio, alias, responsable de datos, marca/dominio/WhatsApp; textos profesionales | Mismo titular fiscal y cuenta; contador/abogado entregan texto, criterio de arrepentimiento, registro/retención y supresión. | P07/P08/P21 |
| 3 | Excepciones de seguridad y políticas incompletas de §2 | Aprobar autenticación por tipo de actor; 12 h admin [supuesto]; reprogramación con intento nuevo, reglas de saldo/cero/pago tardío y familia propuestas. Sin aprobación, frenar esos endpoints. | P01/P02/P06/P09/P16 |
| 4 | Postgres, región, backup y presupuesto | Neon provisional con backup diario y restauración ensayada; comparar Supabase antes de contratar. No aceptar gratis como garantía de recuperación. | P05 |
| 5 | Fotos, retención y acceso | Blob privado detrás de interfaz; separar reclamos de fotos compartibles, tokens vencibles; plazo de retención definido con profesional, no inventado. | P11 |
| 6 | Geocoder, pin, polígonos y depósito | USIG si licencia/cuotas permiten; Google solo resolviendo restricciones. Operaciones valida polígonos y dirección del depósito; quitar convenio abierto. | P14/P15 |
| 7 | DEV-05 y contabilidad del reclamo | $8.000 y <2 reclamos previos/30 días solo como supuestos iniciales, configurables; calidad solamente, equivocado/faltó requieren admin. Contar previos abiertos/aprobados/resueltos; revisar rechazados por abuso. | P17 |
| 8 | Caja 12 o 15 kg y frío | 12 kg hasta prueba física con 25 % de margen; conservar frío en diciembre. Invierno: decidir tras medición, no por calendario solo. | P10/P12 |
| 9 | Reemplazos, etiquetas y muestra | Sin recargo, devolución de diferencia; dos vistas de etiqueta; 1/5 con segundo operador [supuesto]. Elegir tamaño físico si 40 mm + contenido no entra en 100×60. | P10/P12 |
| 10 | Parámetros, cupos y fechas excepcionales | Arrancar con supuestos documentados 5 min/18 km/h/12 pedidos/160 kg/1,4; Operaciones confirma capacidad y segundo viaje. S4 23/12 o alternativa 7/1 con horario MCBA confirmado; recalcular si cambia S1. | P06/P15 |
| 11 | Cuenta MP y canal de avisos | Transferencia/link manual hasta conciliación validada; WhatsApp manual autorizado con datos mínimos. Reembolso automático y factura API siguen apagados aunque MP cobre. | P08/P21 |
| 12 | Capacidad de implementación y revisión | Confirmar 6 h/día [supuesto], quién revisa dinero/permisos y disponibilidad del 8/12; elegir modo producto solo tras medir en S3. | Estimación/P20/P22 |

## 8. Trazabilidad

`TRAZABILIDAD.md` contiene el inventario inicial, el mapa FO, los pasos responsables y el diseño del script a implementar en P01. Ningún requisito nuevo se marca hecho por tener una fila o un test que solo lo mencione. Las funciones DIF permanecen diferidas aunque sus ganchos lleguen a estar hechos.
