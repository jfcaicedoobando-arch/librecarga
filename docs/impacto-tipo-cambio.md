# Impacto del tipo de cambio USD en LibreCarga y MCP

Este inventario describe el comportamiento que motivó la corrección, en la revisión `29b6512a08`. Se siguieron los lectores de la aplicación y de Edge, las funciones de [la base de referencia](../supabase/schema/baseline.sql) y sus reemplazos en el orden de [replay de Drizzle](../drizzle/replay.json) hasta 0259. Las migraciones antiguas por sí solas pueden mostrar versiones ya reemplazadas. La sección siguiente detalla el alcance de la actualización. El inventario de módulos identifica dónde revisar los importes.

**La corrección de la consulta alcanza primero a quienes vuelven a pedir el dato.** Un pago ya registrado conserva su valuación, una factura timbrada conserva su XML y un reporte que consulta el catálogo por fecha puede cambiar aun cuando se abra un periodo anterior.

## Corrección en 13.824.153

El [artículo 20 del CFF](https://www.diputados.gob.mx/LeyesBiblio/pdf/CFF.pdf) contempla el tipo de cambio de adquisición de la moneda extranjera. Cuando no hay adquisición se usa la publicación del día anterior a la causación y, si no hubo publicación, la última anterior. Determinar la fecha de causación y comprobar los soportes corresponde a cada operación. La referencia de pago en USD se resuelve así.

1. Consultar el indicador 158 de [SIDOF](https://sidof.segob.gob.mx/datos_abiertos), con el día objetivo excluido. Comprobar el valor de liquidación de la misma fecha de aplicación en SF60653 si se dispone de la serie. Una discrepancia impide usar el resultado. El plazo máximo de siete días entre publicación y aplicación es un control interno de cobertura.
2. Conservar el dato de la publicación y el día de aplicación por separado. Una fecha manual se respeta y no se etiqueta como publicación oficial. La sustitución web y MCP exige la fila del día y su procedencia o una tasa respaldada explícitamente. La consulta de referencia EUR sigue un circuito independiente.
3. Actualizar mediante [0262](../drizzle/migrations/0262_publicacion_dof_usd.sql) sólo el corte verificado de USD de origen automático. Son 183 días del 30 de junio al 29 de diciembre de 2026 y 127 publicaciones distintas. Las huellas anterior y posterior de la migración controlan la integridad de la operación. No se reescriben cobros, comprobantes, conciliaciones ni envíos a LibrePaq.

La comprobación independiente comparó la selección diaria del 1 de enero al 28 de diciembre de 2026 con las columnas de publicación y pago de [Banxico](https://www.banxico.org.mx/tipcamb/tipCamMIAction.do). Coincidieron 362 de 362 fechas. Para reproducir el cotejo se puede consultar [el rango del catálogo](https://sidof.segob.gob.mx/dof/sidof/indicadores/158/20-06-2026/29-12-2026) y comparar, para cada día, la publicación inmediatamente anterior con el valor para solventar obligaciones de ese día. El 29 de diciembre se verificó en la tabla diaria.

| Día de aplicación | Publicación del DOF | MXN por USD |
| --- | --- | ---: |
| 13 ago 2026 | 12 ago | 17.1092 |
| 18 ago 2026 | 17 ago | 17.0218 |
| 20 ago 2026 | 19 ago | 17.0638 |
| 27 ago 2026 | 26 ago | 16.9460 |

## Origen del desfase

En [banxicoDof.ts](../supabase/functions/_shared/banxicoDof.ts), `fetchUsdDof` pedía SF43718 y `extraerPublicacionDof` elegía la última observación positiva anterior al día objetivo. SF43718 fecha el FIX por determinación. Al tratar ese día como publicación, el sistema podía usar un valor adelantado. El problema se propagaba tanto a la carga de `tc-dof-diario` como a la consulta de `exchange-rates`.

Hay tres fechas que deben poder distinguirse al investigar una diferencia.

| Fecha | Qué significa | Verificación |
| --- | --- | --- |
| Determinación | Día al que Banxico atribuye el FIX | Identificar qué representa el eje de fechas de la serie solicitada. |
| Publicación | Día en que aparece en el DOF | Para la referencia automática USD, elegir la última publicación disponible estrictamente anterior al día de aplicación. Conservar la fecha real en `fecha_publicacion_usd`. |
| Aplicación | Día del pago, emisión u operación en México | `tipos_cambio_dof.fecha` identifica el día para el que se obtuvo la referencia. Buscar por `fecha <= día` evita aplicar un segundo desplazamiento. |

Ejemplo con dos publicaciones consecutivas. Si el lunes se publica 18.10 y el martes 18.30, la referencia del martes es 18.10 y la del miércoles es 18.30. Si faltan publicaciones hay que buscar la última anterior y comprobar cobertura. Restar un día natural al FIX no resuelve fines de semana o feriados. El día civil de `America/Mexico_City` puede diferir de UTC. Los usos de `CURRENT_DATE` requieren comprobar la zona de la sesión.

### Lecturas y persistencia

- `tc_dof_vigente` obtiene la fila más reciente hasta la fecha. `tc_dof_moneda` busca hacia atrás por moneda con dato distinto de cero y devuelve 1 para MXN. Pueden discrepar en EUR si la última fila carece de esa moneda. Mantener separada la serie EUR.
- `tc_para_documento` prioriza el TC del documento mayor a 1, luego el catálogo por fecha, luego el embarque y finalmente devuelve `sin_tc`. `a_mxn_doc` hereda la prioridad. `tc_dof_cobertura_faltante` detecta faltantes, pero un número plausible puede tener una fecha de publicación incorrecta.
- El catálogo es global. En la revisión analizada, `tc_dof_upsert_manual` restringía la captura a `super_admin` y marcaba `origen = manual`, pero podía conservar la fecha de publicación de la fila automática reemplazada. La fecha residual y el texto de `fuente` son insuficientes para acreditar la procedencia.
- En `src/features/catalogos`, `fetchExchangeRates` consulta Edge y [fetchTcDofPorFecha](../src/features/catalogos/services/tipoCambioDof.ts) lee la tabla directamente. `exacto` compara días de aplicación. Revisar las etiquetas en `TabTipoCambioDof` y `useTcInicial`. Invalidar los resultados persistidos de `exchange-rates` y las consultas por fecha al cambiar la fuente. Distinguir un estimado marcado como `esFallback` de una referencia verificable.

## Cobros, REP y sustituciones

| Momento | Recorrido | Efecto del cambio |
| --- | --- | --- |
| Cobro individual | `DialogRegistrarPago` → `useExchangeRates(fecha)` → [registrarPagoDerivados](../src/features/facturacion/domain/registrarPagoDerivados.ts) → `useRegistrarPagoSubmit` | La fecha editable y la captura manual, cuando aplica, determinan la valuación que se guarda en `pagos_factura.tipo_cambio`. Comprobar que un estimado no termine aceptado como dato automático. |
| Cobro por lote | `usePagoClienteLoteState` → `useTcDofPorFecha` del catálogo → `pagoClienteLoteHelpers` | Parte de la tabla por fecha y entrega `tipo_cambio_usd`. Comparar el resultado con el individual para el mismo día, moneda y procedencia. |
| Primer timbrado del REP | `facturapi-emitir-rep/precargaPago.ts` → `etapaContexto.ts` → [helpers.ts](../supabase/functions/facturapi-emitir-rep/helpers.ts) | Se lee el TC guardado en el pago. La validación 5–40 para divisas detecta el factor 1, pero admite un TC plausible del día equivocado. Un pago pendiente requiere revisar su valuación antes de timbrarlo. |
| Sustitución fiscal | [0252_rep_fiscal.sql](../drizzle/migrations/0252_rep_fiscal.sql) → `rep_fuente_fiscal` → `_mcp_rep_fuente_v2` → `mcp-librecarga/rep.ts` y `_shared/sustitucionRep/sustitucion.ts` | La propuesta vuelve a consultar el catálogo y los datos del cobro. La ruta fiscal tiene controles propios de vigencia, conciliación y evidencia. |

En un cobro USD de una factura USD, el pago necesita su valuación en MXN por USD (`TipoCambioP`, campo `exchange` del pago). El saldo se aplica en USD y se omite el `exchange` del documento relacionado. En monedas distintas la `EquivalenciaDR` expresa unidades de la moneda del documento por unidad de la moneda pagada. Un cobro MXN puede tener una conversión convenida sin enviarla como TC de un pago extranjero. Revisar también los grupos de IVA y las retenciones con el XML. `conciliarRepIsr` comprueba el resultado contra lo esperado y por sí solo no acredita la publicación.

En 0252, la selección permitía `t.fecha <= p.fecha_pago` y evaluaba `coalesce(t.fecha_publicacion_usd, t.fecha)` entre siete y un día antes del pago. La segunda condición podía convertir una fecha de aplicación antigua en supuesta publicación. Para validar una propuesta importa tanto el importe como el origen de la referencia.

`_mcp_rep_preparar`, `_mcp_rep_guard`, `_rep_validar_fiscal` y el registro de la sustitución comprueban la fuente y la evidencia de la operación. Si cambia `versionFuente` hay que regenerar y revisar la propuesta. El soporte manual de la ruta directa requiere su propia evidencia y MCP no lo habilita. Antes de reintentar una sustitución iniciada, revisar el estado y acuse del intento existente. Evitar duplicar cobros o reemplazar automáticamente documentos timbrados.

## Otros módulos alcanzados

| Área | Punto de lectura | Qué queda guardado o puede variar |
| --- | --- | --- |
| Facturas emitidas | `_factura_tc_dof_obligatorio` y [fechaEmision.ts](../supabase/functions/facturapi-emitir/fechaEmision.ts) | El trigger resuelve el TC al insertar o modificar fecha, moneda o TC del borrador. Exige cobertura y tolera hasta dos días hábiles de rezago de la fila. Al cambiar el día, Edge realinea la emisión y dispara el cálculo. En el mismo día puede conservarse el valor anterior. Con UUID fiscal el trigger omite el recálculo. |
| Conversión, refacturación y garantías | Drizzle 0075, 0082, 0182 y 0206 | Los nuevos borradores pasan por el trigger. `materializar_factura_retencion_garantia` también consulta `tc_dof_moneda` y contempla el TC del embarque. |
| Notas de crédito a clientes | `notaCreditoDraftPolitica` y `facturapi-emitir-nota-credito/helpers.ts` | El borrador hereda el TC de la factura y el emisor usa el dato de la nota. Conservar el vínculo con el CFDI original. |
| Proveedores y buzón | `_shared/cfdiParser.ts`, `useModoBuzonWiring`, `VincularEmbarqueSection`, `useNcProveedorTipoCambio` y `_nc_prov_tc_moneda_convertible` | Distinguir el TC del XML de las sugerencias por fecha y de la conversión entre monedas. El hook homónimo `cxp/hooks/useTcDofPorFecha.ts` invoca Edge. |
| Pagos a proveedores y anticipos | `usePagoProveedorForm.tcDof`, `usePagoLoteState`, `useRegistrarAnticipoDefaults`, `AplicarAnticipoDialog`, `aplicar_anticipo_a_factura` (0153), `convertir_monto_dof` y `guard_pago_proveedor` | Revisar tanto la sugerencia como la validación en SQL. La aplicación de un anticipo puede usar la fecha de aplicación y recurrir al valor guardado. |
| Cotizaciones, costos, embarques y proformas | `useTcInicial`, `TipoCambioCotizacionCard`, `tarifas/queries.helpers.ts`, `useProformaTcRecovery` y `_embarques_sembrar_tc_dof` | Las sugerencias iniciales y los faltantes pueden cambiar. `tcEmbarqueDof.ts` compara contra la creación. `actualizar_tc_embarque_dof` es una operación explícita sobre embarques abiertos. |
| Cierre, seguros y utilidad | `_totales_cierre_embarque`, `validar_cierre_embarque`, `pnl_financiero_embarque`, `embarque_margen_servicio`, `seguro_facturas_elegibles` y `_seguro_validar_factura_proveedor` | Los cálculos y validaciones que usan `tc_para_documento` pueden variar cuando falta TC documental. Por `a_mxn_doc` también se alcanzan `_cxp_validar_aprobacion` y `assert_nc_no_excede_saldo`. |
| Resultados y reportes | `eerr_resumen_anual`, `profit_por_cliente` (0120), `reportes_resumen` y [estadoResultadosTc.ts](../src/features/profit/services/estadoResultadosTc.ts) | Comparar la prioridad por módulo. La vista de resultados puede preferir el embarque antes que el historial, a diferencia de `tc_para_documento`. Un reporte regenerado puede variar sin cambios en el CFDI. |
| Cartera y crédito | `_cxc_calcular_corte` (0121), `useCarteraAging` y `useValidarLimiteCredito` | El cálculo al corte usa la referencia de su fecha. Distinguir una vista recalculada de un corte ya certificado. `cxc-estado-cuenta-enviar/totales.ts` sólo comparte el cálculo del día mexicano. |
| CRM, proveedores y paneles | `crm_higiene_pipeline`, `crm_puntaje_detalle`, `crm_reporte_datos`, `_dashboard_summary_calc`, `dashboard_summary_datos`, `proveedor_estado_cuenta`, `proveedor_inteligencia` y `proveedor_salud` | Hay lecturas directas de la tabla y referencias al día actual o a la fecha del documento. Corregir sólo un hook dejaría estas rutas fuera. |
| Dirección y Tesorería | `useDireccionKpis`, `useDashboardEjecutivoFacturacion`, `useFlujoProyectado`, `useResumenTesoreria` y `useTraspasoForm` | Los equivalentes de indicadores y proyecciones se vuelven a calcular. Verificar por separado el valor propuesto al capturar traspasos. |
| Integración LibrePaq | `lp_rate` de [0158_librepaq_fuentes.sql](../drizzle/migrations/0158_librepaq_fuentes.sql) | Usa 1 para MXN, TC documental válido o catálogo. Revisar devengos, ajustes, aplicaciones, saldos, apertura bancaria, diferencias cambiarias y cierres al regenerar vistas previas. Conservar los acuses existentes y el estado de la cola. |

## Verificación antes de corregir históricos

1. Contrastar valores y fechas con publicaciones conocidas en días consecutivos, fin de semana, feriado y cambio de día UTC. Incluir datos faltantes, manuales, duplicados y una publicación posterior al corte.
2. Comparar la carga diaria, la consulta por fecha, la tabla, el cobro individual, el lote y la vista previa MCP. Repetir con caché previa y sin ella. Verificar importe, origen y las dos fechas.
3. Probar con datos aislados un borrador del mismo día, uno del día anterior, pagos USD/USD, MXN/USD y USD/MXN, una parcialidad con impuestos y un pago pendiente con TC anterior plausible. Comparar el payload y los importes resultantes sin emitir.
4. Para cualquier revisión histórica, clasificar primero referencias del catálogo, valores pactados o documentados y estimaciones. Comparar los reportes y las vistas previas con su valor anterior. Una diferencia de referencia por sí sola no determina que proceda una sustitución.
5. Mantener separados el cambio de código, cualquier corrección del catálogo global, `backfill_tc_dof_documentos`, la modificación de pagos, los timbrados, las cancelaciones y el envío contable. Cada intervención requiere revisar su alcance y preservar evidencia del valor original.
