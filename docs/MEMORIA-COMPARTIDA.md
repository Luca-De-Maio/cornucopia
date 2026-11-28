# Memoria compartida: Codex y Claude

Actualizada: 27/11/2026. Guardada por pedido explícito de Luca para compartir
contexto con Claude. No se implementaron estas funciones.

## Compra sin email ni cuenta

Ante la pregunta de cómo registrar clientes sin email, el criterio propuesto
para el piloto es **compra sin cuenta + verificación manual por WhatsApp +
link privado del pedido**. El email no es requisito para comprar.

- Checkout registra nombre, teléfono y dirección; crea el pedido y su link
  privado con token. Registrar una compra no requiere crear credenciales.
- Escribir un teléfono no prueba titularidad. No mostrar historial, consumir
  saldo anterior ni modificar el perfil de un cliente por coincidencia de teléfono.
- El cliente inicia WhatsApp desde la confirmación. El negocio verifica el
  número de la conversación antes de compartir enlaces privados o habilitar
  saldo anterior. La implementación debe definir evidencia, actor y fecha
  de esa verificación; un botón wa.me por sí solo no verifica nada.
- Desde el link autorizado podrá consultar el pedido, reclamar y pagar
  un reajuste, cuando esas funciones estén implementadas.
- En el piloto, Notifier prepara mensajes de WhatsApp y una persona los envía.
  No prometer notificaciones automáticas: WhatsApp Business sigue DIF-03,
  diferido y apagado.
- Email opcional y verificado para quien quiera avisos por correo.
- Ingreso con código SMS/WhatsApp es una alternativa futura, fuera del alcance
  inicial. Staff usa usuarios, roles y sesiones propios, separados del cliente.

## Reajuste cobrable

Luca pidió contemplar el cobro del reajuste y su notificación. La propuesta
es **un cobro adicional vinculado al pedido**, sin editar el pago original.

- Ejemplo ilustrativo, no dato del negocio: pago original $40.000, ajuste
  +$800; aviso con detalle y botón para pagar esos $800.
- Calcular la diferencia en servidor con precios originales y reglas de peso
  vigentes. Conservar el tope actual del 10 % al exceso cobrado.
- Diferencia negativa: saldo/devolución según política existente; cero: sin cobro.
- Si la diferencia positiva ya figura como deuda en credits, cobrarla genera
  un asiento compensatorio. No volver a cobrarla en el próximo pedido.
- Resolver atómicamente la carrera entre pagar el reajuste y absorber esa
  deuda en otro pedido. Una obligación no se liquida dos veces.
- Correcciones con motivo, actor y versiones; nunca borrar un pago acreditado.
  Pago tardío de versión anulada requiere conciliación.
- Transferencia manual primero; MP separado cuando exista integración segura.
  No autoriza cargos automáticos a tarjetas.

## Correo transaccional: propuesta, no contratación

Se propuso Resend detrás de Notifier, con dominio verificado, fake para tests,
outbox durable, idempotencia propia y reintentos. Referencia oficial consultada
el 27/11/2026: https://github.com/resend/resend-openapi/blob/main/resend.yaml.
Proveedor, presupuesto y términos deben validarse antes de implementar.

Eventos propuestos: confirmación del pedido, reajuste disponible,
corregido/anulado y pago del reajuste acreditado. Estados de envío separados
de estados financieros; una falla de correo no revierte un cobro.
No mandar enlaces privados a un email cambiado sin verificar ni incluir
contacto, dirección o fotos innecesarias. Sin campañas ni tracking de apertura.

## Próximo trabajo y decisiones pendientes

El prompt entregado a Luca pide **actualizar especificaciones y plan antes de
implementar**, con IDs REA-* y NOT-* y dos PRs/sesiones: libro y liquidación
del reajuste; correo transaccional conectado a sus eventos. El plan actual de
22 pasos todavía no incorpora esta ampliación y debe reestimarse.

Pendiente de decisión explícita: si la deuda del reajuste bloquea entrega;
cuándo/cómo se emite y vence su solicitud; procedimiento verificable de
titularidad por WhatsApp; alcance y vencimiento de tokens; obligatoriedad
futura del email; proveedor y configuración de correo. Las recomendaciones
anteriores no deben convertirse en reglas nuevas sin documentar estos huecos.

No se enviaron correos ni mensajes, no se contrataron servicios, no se
implementó registro/reajuste y no se hizo deploy o push.

## Ejecución de la fase 3 (27–28/11/2026)

Claude ejecutó el plan v2 hasta P19. Quedaron bloqueados P04 (cuenta de Neon), P11 (fotos, d05) y P14/P15 (d06).
Las correcciones hechas al plan durante la ejecución están en `PLAN-IMPLEMENTACION.md` («Correcciones durante la
ejecución»); el detalle por paso, en las notas de `TRAZABILIDAD.md`. Estado: 210 tests, 49/84 IDs hechos.
Luca propuso un chat que arme el carrito: quedó como propuesta L4 con decisión d14 (proveedor y costo), sin construir.
No hubo commits, deploy ni mensajes enviados.
