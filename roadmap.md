# Roadmap — Pricing por modo

## Idioma de PDF de cotizaciones
- [x] Selección de español/inglés para cotizaciones y tarifarios, sin cambiar datos ni importes.
- [x] 44 pruebas focalizadas aprobadas, lint focalizado y build OK; descarga en navegador y revisión visual de PDFs sintéticos en ambos idiomas. Se acortaron dos etiquetas inglesas para evitar palabras partidas. CI/RLS completos quedan en GitHub Actions.

## REP F1015 — conciliación sin timbrar
- [x] Conciliación preparada para nuevos cobros de facturas históricas: evidencia confirmada con el proveedor, sin restaurar ni duplicar cobros ni alterar saldos/impuestos. RESICO y retimbrado del mismo pago conservan sus candados.
- [x] 77 pruebas Deno y 27 pruebas de pantalla/servicio focalizadas; Deno check y lint aprobados. Caso F1015 con importes/bases capturados e identidades de prueba; ninguna emisión real ni cambios a los pagos existentes. CI/RLS completos quedan para GitHub Actions.
- [x] Activar únicamente facturapi-emitir-rep: despliegue oficial exitoso desde f794f1a88d215f745435080002f10beadb638863, autorizado por Saretshaar; sin timbrar ni modificar cobros.
- [ ] Verificar la conciliación con Facturapi real: no se invocó la emisión; espera una vía de comprobación que no timbre ni altere documentos.

## Oportunidad perdida cierra cotizaciones y Pricing
- [ ] Regla en base (trigger AFTER UPDATE OF etapa_id en crm_oportunidades, al entrar a etapa tipo perdida): cotizaciones vivas Borrador/Solicitada/Enviada -> Rechazada con fecha_rechazo; solicitudes borrador/enviada/asignada/en_proceso/info_requerida -> cancelada bajo lc.pricing_rpc; respondidas/cotizada/sin_opcion no se tocan (decisión de Saretshaar). Sin tocar guard_estado_cotizacion ni LC_COT_EMBARQUE_VIVO. Espera a hlopezb: producción va en 0207 y aplicar arrastra 0208-0213 (LibrePaq); activar sólo cuando él las aplique.
- [ ] Pantalla: aviso en el diálogo de motivo de pérdida y refresco de cotizaciones/Pricing al mover etapa; prueba focalizada.

## Almacenaje con almacén proveedor
- [x] Base: modo Almacenaje, tarifas con proveedor, fechas, servicios y salidas con RLS.
- [x] Base: cálculo de estadía, confirmación de ingreso/cargos, resolución de salidas, portal y cierre.
- [x] Pricing: captura independiente/agregada, tarifas de almacén y selección combinada.
- [x] Cotización: prefill, costos/ventas, PDF y handover sin duplicados.
- [x] Operación: pestaña Almacenaje, ingreso, salidas y cargos reales.
- [x] Portal: listado, detalle y solicitud de salida total.
- [x] Pruebas focalizadas, formulario revisado en pantalla sin guardar, esquema y guardias estructurales verdes; CI/RLS completos quedan para GitHub Actions.

## Recorrido autorizado PRUEBA01
- [ ] Crear cotización exclusiva de prueba, aceptar, programar 11/12/2026 y comprobar bandera amarilla y candado de handover; espera una vista previa conectada. No usar esa fecha con una tarifa que inicia en enero.
- [ ] Comprobar handover manual cuando la tarifa permita operar y eliminar PRUEBA01 al concluir exitosamente; sin correos a clientes ni cambios a ventas reales.
## Hallazgos Sentry 04/12/2026
- [x] 9T: búsqueda segura de cuentas existentes en brokers, clientes y agentes; verificado rechazo 409 sin invitación ni cambios, y cerrado en Sentry.
- [x] 9S: diagnóstico seguro desplegado; 401/403 se conservan y las fallas transitorias responden 503.
- [ ] 9S: confirmar la causa real con un evento nuevo diagnosticable.
- [x] 7G: código revisado del candado preservado sin datos privados; la regla de proforma no cambió.
- [ ] 7G: publicar el frontend para identificar el candado en el próximo evento (espera autorización de publicación).
- [x] Pruebas focalizadas, Deno check y build de vista previa aprobados.
## Activación autorizada del PR #568
- [x] Corregir incompatibilidades de tipos JSON/campos calculados sin tocar archivos generados; vista previa build OK, 43 pruebas focalizadas y lint de los cuatro archivos aprobados.
- [x] Aplicar el SQL idéntico de 0125 (registrado automáticamente como 0126); verificados ERRCODE 42501 antes del UPDATE y permisos de ejecución.
- [x] Desplegar las ocho Edge Functions solicitadas; despliegue exitoso y OPTIONS 200 en las ocho, sin timbrar ni enviar correos.

## Pricing
- [x] Mover «Tipo de avión» de la captura de solicitud a la nueva tarifa aérea; guardar en notas existentes y copiar a la cotización, preservando solicitudes históricas.
- [x] Renombrar en el catálogo «Pick UP» (INL-PUP) y «Delivery» (INL-DLV) para que aparezcan con ese nombre en el selector de recargos; 1114 pruebas focalizadas y lint aprobados.
- [x] Agregar cuatro conceptos de cargos agrupados origen/destino por Naviera/Agente al selector de recargos, sin desglose automático.
- [x] Barrido de pantallas de vigencia: sugerencias por modo, apertura/respuestas y cambio de tarifa en cotización; 104 pruebas focalizadas y lint aprobados.
- [ ] Vigencia en base: selección marítima y vínculo Pricing pendientes de autorización específica; revalidación al embarcar requiere confirmar alcance sin alterar acuerdos aceptados.
- [x] Restaurar vigencia aérea según fecha tentativa de carga: 27 pruebas focalizadas y lint aprobados; revisión en sesión real del respaldo sin fecha, sin modificar solicitudes.
- [x] MSDS: adjuntar PDF identificado y bloquear envío de carga peligrosa sin archivo; aviso y selección verificados en pantalla, rechazo transaccional y 47 pruebas focalizadas.
- [x] Conectar etiqueta Cotizada/Finalizada y ocultar cotizar cuando exista cotización vinculada.
- [x] Fase 1a: quitar "g" de la captura nueva
- [x] Fase 1b-1: SLA en horas hábiles (L-V 9-18, sáb 9-14 CDMX)
- [x] Fase 1b-2a: submodalidad, CPT/CIP y obligatorios por modo en servidor
- [x] Fase 1b-2b: SLA por modo
- [ ] Fase 1b-2c: LCL bultos/CBM, modo heredado al cotizar; paso 0 de modo/submodalidad, CPT/CIP, obligatorios y SLA por modo (requiere cambio de base y huella de Pricing) — SLA en horas hábiles; L-V 9-18 y sáb 9-14 (CDMX)
- [ ] Fase 2: cargos estructurados — espera validación fiscal
- [ ] Fase 3: aéreo (aeropuertos CSV)
- [ ] Fase 4: terrestre
- [ ] Fase 5: operación de Pricing
- [x] Fase 6 (parte 1): recotizar por versión y costo cotizado vs real
- [ ] Fase 6 (parte 2): motivos de pérdida, indicadores y carga Excel (sin aprobar)

## Cartas encomienda (plan de Saretshaar, 30/12/2026)
- [x] Base: catálogo de agentes aduanales, y agente aduanal, buque y viaje en el embarque (migración 0292 aplicada y registrada en los controles de historial).
- [x] Catálogo "Agentes aduanales" en Costeo (alta, edición, desactivar).
- [x] Formulario de embarque: agente aduanal + patente (paso 1), buque + viaje (paso 2).
- [x] Carta encomienda en PDF (ONE, CMA CGM, Wan Hai, COSCO) con hoja membretada y firma privadas, y aviso de datos faltantes. Revisado en pantalla sin guardar datos; PDF de Wan Hai descargado con datos simulados.
- [ ] Guardar un embarque real con agente aduanal, buque y viaje: no se probó para no modificar embarques de producción; espera a que Operaciones capture el primero.
- [ ] `db:postcheck` y baseline de esquema: quedan para GitHub Actions / hlopezb (el entorno local no tiene dict_snowball).
