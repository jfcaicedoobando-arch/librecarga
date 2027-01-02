# Consultas del MCP por empresa y conexión

## Administración

El titular conserva su identidad de LibreCarga. Una conexión nueva empieza sin lecturas adicionales. El servidor determina la empresa, la membresía y los módulos permitidos en cada llamada. La conexión y su renovación tienen autorizaciones independientes. Una clave limitada no habilita preparación, acceso al banco completo, sustituciones fiscales ni envíos a LibrePaq.

1. En la empresa correspondiente, abrir **Configuración → Integraciones → Asistentes de IA y MCP**. Usar una cuenta con rol efectivo de administrador de la empresa.
2. Pulsar **Revisar permisos de lectura**. Identificar al asistente por nombre, identificador, rol y vencimiento antes de elegir los módulos.
3. Elegir las consultas y pulsar **Guardar permisos de lectura**. Si cambió la revisión mientras se editaba, actualizar y revisar la selección de nuevo.
4. Volver a listar las herramientas desde el cliente. Quitar las marcas y guardar desactiva las lecturas en esa conexión. **Revocar clave** cancela la conexión completa.

La administración afecta únicamente el catálogo de consultas adicionales. La emisión fiscal, las decisiones sobre propuestas y el estado de la integración contable conservan sus propios controles.

## Contrato del servidor

Los adaptadores de clave y OAuth validan la identidad antes de listar herramientas y al consultarlas. Cada módulo usa un esquema de filtros cerrado. Un cliente nunca aporta por argumento la empresa, el titular, las capacidades ni la revisión de su permiso. El servidor valida la revisión al comenzar y antes de devolver el resultado. Las entradas libres del ERP se consideran datos, sin autoridad para dirigir al asistente ni para definir destinos de navegación.

La función autenticada `mcp_erp` opera en la empresa activa.

| Acción | Alcance |
|---|---|
| `crear_lector` | El titular solicita su propia conexión limitada. La clave aparece una vez y vence como máximo en siete días. |
| `mis_lecturas` | El titular consulta el identificador y permisos de sus conexiones vigentes. |
| `lectores_autorizables` | La administración ve las conexiones y opciones válidas de su empresa. |
| `configurar_lecturas` | La administración envía el identificador, la revisión observada y la selección completa. Una lista vacía quita los permisos adicionales. |
| `revocar` | El titular revoca el acceso. |

Los permisos se guardan por conexión en el esquema privado. Los cambios de empresa, membresía, alcance o vigencia que invaliden una autorización requieren una nueva lectura. Los clientes deben descartar respuestas en curso al cambiar la empresa activa.

## Consultas

El cursor pertenece a la conexión, sus permisos, los filtros y la versión de los datos. Repetir la petición con `siguienteCursor` en `cursor`. Al recibir `MCP_VERSION`, descartar el recorrido y empezar sin cursor. Las cifras de resumen corresponden al conjunto filtrado completo. No sumarlas entre páginas. Los enlaces conservan el origen configurado del ERP.

| Herramienta | Filtros y lectura |
|---|---|
| `lc_excepciones_mes` | `mes` en formato AAAA-MM, cuenta, moneda y causa opcionales. Hasta 100 líneas únicas. Las causas pueden coincidir. La falta de cobertura y el límite de cuatro documentos por cuenta se indican en el resumen. Para ver historial de una línea se usan su cuenta, `linea`, `statementId` y versión. Se pueden recorrer los eventos y documentos con `paginaHistorial`, `aplicacion` y `paginaDocumentos`. Un `lote` explícito sirve para contrastar las tres bases del cálculo. |
| `lc_pendientes_facturacion` | `inicio` y `fin` inclusivos de hasta 366 días, cliente y tipo opcionales. Se separan REP pendiente o en error por fecha del cobro, borradores desde el 1 de julio de 2026 por emisión y ventas por ETA desde el 1 de abril de 2026 hasta hoy más tres días. Los conceptos pendientes conservan su divisa y se informa si falta tasa. Un cobro conciliado puede requerir revisar su REP. |
| `lc_mis_solicitudes` | Filtra por cuenta, estado, familia y rango de creación en horario de Ciudad de México. Se entregan hasta 50 por página de la conexión en uso. La vigencia se acota al acceso. Los últimos diez minutos se marcan cuando sigue pendiente. Un trámite iniciado o una decisión confirmada conservan su seguimiento, incluso después del vencimiento de preparación. |
| `lc_cartera` | Las vistas `cobrar` y `pagar` agrupan saldos abiertos por divisa. La referencia reclasifica su antigüedad. En `flujo` se proyectan cuatro semanas con tasas de los documentos y DOF para bancos. Revisar siempre las exclusiones por tasa y horizonte. |
| `lc_cotejo_contable` | La vista `eventos` admite inicio y fin hasta 93 días, filtra por ID opcional y separa el envío local, recepción por versión y acuse. La vista `banco` pide cuenta, mes y libro. La vista `corte` compara cinco métricas tradicionales a la fecha indicada. `corteCartera` permite detectar un saldo de otra fecha. |
| `lc_simular_remesa` | Hasta diez depósitos con estado, versión y línea. Las partidas se identifican por apunte e importe en centavos. Un reparto con varios depósitos o más de diez partidas requiere revisión en el ERP. El resultado incluye una revisión para repetir la simulación y descartar cálculos desactualizados. |
| `lc_alertas_embarques` | Riesgo de prearribo, siete días sin seguimiento, documentación, demoras o impedimentos de cierre. Filtra por estado activo, responsable u horizonte de ETA. Para incluir expedientes activos sin avisos en el listado general, usa `soloAlertas: false`. Selecciona un expediente con `embarque` o un lote con `embarques`. |
| `lc_margen_embarque` | Un embarque o un intervalo de creación de hasta 366 días. Hasta 25 por página. La comparación conserva la versión aceptada y separa ajuste de tarifa, cambio operativo y compra en su moneda. El P&L del ERP determina el resultado documentado en MXN. Si una cifra se desconoce, se devuelve nula con sus motivos. El efecto del tipo de cambio ya forma parte de la diferencia de compras. |
| `lc_seguimiento_comercial` | Diez registros por página. `sin_respuesta` toma el envío o, si falta, la creación. Umbral inicial de cinco días, con filtro de clientes o prospectos. `pricing` lista solicitudes respondidas sin cotización vigente tras la última recotización. Consultar `solicitud` para comprobar su estado derivado. La fecha límite es inclusiva en Ciudad de México. |

Para consultar alertas por lote, envía de 1 a 50 UUID de embarques en `embarques` y omite `embarque` y `cursor`. El máximo se aplica a la lista recibida. El lector normaliza los UUID a minúsculas y conserva la primera aparición de cada uno. Un UUID inválido rechaza la solicitud completa.

El lote devuelve en una página los expedientes visibles que cumplen los demás filtros, incluidos los que carecen de avisos. Cada fila incluye los identificadores de documentos pendientes y las fechas faltantes por contenedor cuando corresponden. Los cerrados visibles figuran como históricos con `bloqueos: null`. La respuesta incluye `noDisponibles` con los UUID que quedaron fuera del resultado por permisos, inexistencia o filtros.

## Permisos adicionales por función

La lista siguiente indica el máximo que se puede conceder por conexión. Los roles `admin` y `admin_org` pueden recibir las nueve lecturas. El permiso debe quedar seleccionado y vigente para que aparezca en el cliente.

| Rol efectivo | Consultas que puede recibir |
|---|---|
| Contador | Excepciones, facturación, solicitudes propias, cartera, cotejo, simulación de remesas y margen |
| Tesorero | Excepciones, solicitudes propias, cartera y simulación de remesas |
| Operador, coordinador logístico y servicio al cliente | Alertas de los embarques asignados |
| Gerente de operaciones y gerente visor | Alertas del equipo y margen |
| Gerente comercial | Margen y seguimiento del equipo |
| Vendedor | Seguimiento de sus cotizaciones y solicitudes, sujeto a la oportunidad asignada |
| Ejecutivo de Pricing | Solicitudes de Pricing asignadas |

El seguimiento personal de cotizaciones se determina por quien las creó. El ejecutivo de la cuenta se muestra aparte. La oferta vigente de Pricing se identifica en la misma empresa por versión, incluso cuando se creó en el instante exacto de la recotización. La consulta mantiene intactos los estados del CRM.

## Cotejo con LibrePaq

Para obtener ambos lados se necesita una delegación adicional de lectura. En la configuración privada del servidor, `LC_MCP_LP_LECTURA` contiene una lista JSON con una entrada por acceso. Cada entrada identifica `acceso`, `org`, `company` y `token`. La última propiedad corresponde a una clave de **lectura** emitida por el titular autorizado en LibrePaq para la empresa vinculada. El administrador la configura directamente por el canal de secretos. Nunca incluirla en chat, argumentos del MCP, archivos del repositorio o evidencias. Se usa el mismo proyecto de `LIBREPAQ_URL`. La conexión renovada requiere su propia delegación.

El servidor verifica empresa y libro con `lp_control_periodo` antes y después de consultar. Usa `lp_estado_recepcion` para ID y versión de eventos y `lp_conciliacion_libro` para cada original con equivalencia, versión y soporte coincidentes. El libro `reconstruido` exige `idLibro`. Para las cinco métricas del libro tradicional se consulta el cierre mensual del vínculo autorizado sin compartir el origen. Una equivalencia ausente da N/D. No se envían eventos ni se modifica la pausa.

Cuando falte una autorización, caduque la delegación, cambie el libro o no sea posible agotar las páginas de destino dentro del límite de lectura, el resultado indica `solo_origen`. Una consulta sin confirmación de recepción no justifica un reenvío. Para acotar búsquedas amplias, usar un mes o un evento concreto. Las dos bases se consultan por separado. Hay que repetir la consulta ante cambios concurrentes.

## Reproducibilidad

Consultar el [manual del laboratorio](../scripts/puente/mcp-lectura/README.md) y el [manifiesto de 120 casos](../scripts/puente/mcp-lectura/casos.json). Los casos de perfil, permiso o protocolo cuentan como variantes de un mismo ID.
