# Roadmap — Pricing por modo
## Hallazgos Sentry 04/12/2026
- [ ] 9T: corregir búsqueda de cuenta existente al invitar broker sin degradar roles ni enviar correos de prueba.
- [ ] 9S: conservar diagnóstico seguro del fallo de validación sin tratar indisponibilidad como sesión inválida.
- [ ] 7G: identificar candados de proforma en telemetría sin exponer datos ni modificar reglas.
- [ ] Ejecutar pruebas focalizadas y cerrar sólo los errores cuya corrección quede verificada.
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
