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

## Contrato previsto para el cotejo entre sistemas

El adaptador deberá comprobar la relación LC–LP vigente, el alcance propio de lectura en LibrePaq y el libro solicitado. La vía de lectura no debe aceptar claves ni destinos como argumentos del asistente. El permiso de un sistema no concede el del otro.

- `lp_recepcion_bancaria` verifica la empresa de destino, el mes, la cuenta y el soporte recibido.
- `lp_estado_recepcion` compara evento y versión exactos. Una respuesta vacía no demuestra rechazo. Las páginas deben agotarse.
- `lp_conciliacion_libro` distingue la evidencia, la incorporación, la aplicación y la póliza. La clave de la línea de origen es `source_id` en LibreCarga y `sourceId` en LibrePaq.
- `lp_control_periodo` usa el libro tradicional o un borrador reconstruido identificado. Una selección ambigua requiere elegir el borrador.
- `lp_expediente_poliza` aporta el detalle permitido. Las cifras sólo se cotejan con cobertura y fechas compatibles.

Sin acceso de destino comprobado corresponde una respuesta parcial del origen. La pausa sigue vigente, sin reenvíos ni consultas fiscales externas.

## Reproducibilidad

Consultar el [manual del laboratorio](../scripts/puente/mcp-lectura/README.md) y el [manifiesto de 120 casos](../scripts/puente/mcp-lectura/casos.json). Los casos de perfil, permiso o protocolo cuentan como variantes de un mismo ID.
