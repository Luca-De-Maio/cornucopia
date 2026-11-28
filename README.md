# Verdulería: plataforma, etapa 1

Tienda (front office) y back office para operar un día de reparto con preventa.

## Correr

```bash
npm install
npm run dev            # http://localhost:3000  ·  back office en /admin (clave local: verdu-local)
npm test               # 14 tests de Playwright: cuentas + circuito completo en celular
```

Variables (opcionales en local):

| Variable | Para qué |
|---|---|
| `ADMIN_PASSWORD` | Clave del back office. Obligatoria en producción. |
| `NEXT_PUBLIC_BRAND` | Nombre de la marca (hasta elegirla: «Verdulería»). |
| `NEXT_PUBLIC_WHATSAPP` | WhatsApp del negocio, solo números (5491100000000). |
| `DB_PATH` | Archivo SQLite (por defecto `data/verdu.db`). |

Las reglas del negocio están en `src/lib/config.ts`: mínimo $30.000, envío $4.500 abajo del mínimo,
reparto los jueves, cierre a las 21 h del día anterior, ventanas, zonas y tolerancia de peso del 10 %.

## Qué hace

**Tienda** (`/`, `/checkout`, `/pedido/V-0001?t=…`)
- Catálogo por categoría; la canasta para dos se agrega con un botón.
- Productos por kilo con aviso de peso aproximado; hojas, palta y morrón por unidad.
- Checkout con zona, día de reparto y ventana; pago por Mercado Pago o transferencia (por ahora se manda el link por WhatsApp).
- El saldo de pedidos anteriores (ajustes de peso) se descuenta o se suma solo.

**Back office** (`/admin`)
- **Pedidos:** los del día, totales y cambio de estado.
- **Compra:** suma de todos los pedidos redondeada a bultos del Mercado Central, por puesto, con el mensaje de WhatsApp listo para mandar.
- **Armado:** una hoja por pedido con checklist; se carga el peso real y el ajuste pasa al saldo del cliente.
- **Etiquetas:** de pedido (parada, bolsa 1 de 2, FRÍO, QR al pedido) y de producto (peso real y precio), para impresora térmica de 100 × 60 mm.
- **Ruta:** orden de paradas por ventana, link a Google Maps, entregado o falló.
- **Productos:** precio semanal, proveedor y bulto.

## Pendiente para salir a internet

1. Pasar `src/lib/db.ts` y `src/lib/data.ts` a Postgres (Neon o Supabase): SQLite no sirve en Vercel.
2. Mercado Pago Checkout Pro con webhook que marque el pedido como pagado.
3. Marca, dominio y número de WhatsApp.
4. Etapa 2: contabilidad (compras con ticket, gastos, resultado por día), reclamos con foto, convenios de empresa.
