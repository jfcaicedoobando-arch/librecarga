# Cotizar con tarifas de vigencia futura

## Lo que encontré
- El sistema ya acepta tarifas futuras, pero sólo si la solicitud tiene una fecha de carga futura. NOV260001 tiene fecha tentativa de carga 21/11/2026 (ya pasó), así que el sistema usa "hoy" y oculta la tarifa MSC que inicia el 01/01/2027.
- Hoy, al autorizar o aceptar una cotización, el handover y el embarque borrador se crean de inmediato, sin revisar cuándo empieza la tarifa.

## Qué cambia
1. **Cotizar tarifas futuras**: en Pricing y en la cotización se ofrecerán también tarifas que aún no inician, con la etiqueta "Inicia DD/MM/AAAA". Si la fecha de carga está vencida o vacía, se mostrarán las vigentes y las futuras (no sólo las de hoy).
2. **Aviso en la cotización y el PDF**: "Tarifa válida a partir del DD/MM/AAAA".
3. **Aceptar sí, operar no**: la cotización se puede enviar y aceptar. Mientras no llegue la fecha de inicio:
   - No se crea el handover ni el embarque borrador.
   - El botón manual "Crear embarque" muestra "Disponible a partir del DD/MM/AAAA".
4. **Al llegar la fecha de inicio, se desbloquea (manual)**: no se crea nada solo. Aparece el botón "Pasar a handover" en la cotización/oportunidad.
5. **Formulario corto al aceptar con tarifa futura**: el comercial captura la "Fecha estimada de operación" del cliente/prospecto (no puede ser anterior al inicio de la tarifa).
6. **Bandera en la lista de oportunidades** (sin abrirla): "Pendiente de handover · DD/MM/AAAA".
   - Borde amarillo: antes de la fecha estimada.
   - Borde verde, más visible: llegó la fecha estimada; ya se puede pasar a handover.
   - Desaparece al hacer el handover.
7. **Notificación al comercial responsable** de la oportunidad el día de la fecha estimada: "Ya puedes pasar a handover la cotización X".
8. Al dar clic en "Pasar a handover" se usa el flujo actual (handover + embarque borrador, con sus candados de margen).
9. Para NOV260001: basta corregir la fecha tentativa de carga a enero, o funcionará con el punto 1 aunque no se cambie.

## Detalles técnicos
- Front: `tarifasParaPricing`, `coincidencias`, `useSugerenciasTarifaInline`, `opcionesPricingCotizacion`: incluir `vigente_desde > fecha` (manteniendo `vigente_hasta >= fecha`); `tarifaCubreCarga` sin cambio para históricos.
- Migración nueva: helper `_cotizacion_tarifa_inicio(cotizacion_id)` que lee `costeo_tarifas.vigente_desde` del `tarifa_id`; `_cotizacion_crear_handover` y `_cotizacion_embarque_al_aceptar` omiten si `inicio > hoy MX`; `crear_embarque_borrador_desde_cotizacion` rechaza con `LC_TARIFA_AUN_NO_VIGENTE`.
- Columna nueva nullable `cotizaciones.fecha_estimada_operacion date`; RPC `cotizacion_programar_handover(id, fecha)` (valida fecha ≥ inicio de tarifa, rol comercial, misma org) y `cotizacion_pasar_a_handover(id)` que rechaza si inicio > hoy MX y reutiliza la lógica actual de handover/embarque.
- Bandera: lectura en lote por página de oportunidades (cotización aceptada sin handover con fecha estimada) → componente `BanderaHandoverPendiente` (amarillo/verde por fecha MX).
- Notificación: job diario (1 ejecución/día, 07:00 MX) inserta en `crm_notificaciones` al vendedor de la oportunidad una sola vez (marca `notificado_handover_at`).
- Pruebas focalizadas de dominio de vigencia y verificación SQL transaccional; `db:postcheck`. Sin publicar.
