# Plan de correcciones de embarques desde el MCP de LibreCarga

Plan de validación de Compras y Operaciones. Las tres etapas se incluyen en la misma entrega, con autorizaciones independientes. Consulta el [manual del MCP](mcp-librecarga.md#embarques-y-compras-ya-pagadas) para la operación diaria.

## Mejoras propuestas para el mismo PR

Incorporar estas mejoras en las consultas y en la preparación del cierre antes de habilitar las decisiones. Aprovechar las herramientas existentes y mantener sus permisos. Los ejemplos de prueba deben usar expedientes ficticios.

| Prioridad | Mejora | Criterio de aceptación |
|---|---|---|
| 1 | Detectar fechas faltantes por contenedor en el detalle y la preparación del cierre. | En marítimo FCL, identificar por contenedor si falta descarga, devolución o ambas. Evaluar el tipo de servicio incluso cuando el tipo de carga sea «Carga General». Probar LCL, servicio desconocido, contenedores inactivos y fechas parciales. Una fecha en blanco indica falta de captura. No demuestra una demora. |
| 2 | Recuperar los reabiertos en `lc_alertas_embarques`. | Un expediente activo con reapertura posterior al último cierre aparece una vez y se vuelve a evaluar. Conservar la fecha histórica. Excluir cerrados, cancelados y papelera. Si las fechas se contradicen, indicar revisión. Comprobar consulta individual y paginada. |
| 3 | Separar la validación técnica de la revisión del expediente. | Mostrar dos avisos independientes en la vista autorizada de preparación. Uno para venta vigente sin costos ni compras vinculadas. Otro para embarque marítimo con ambos BL marcados «No aplica» y documentación recibida solo en «Otros». Permitir revisar el soporte sin exponer documentos privados. Respetar las excepciones justificadas y las asignaciones de compras compartidas. |
| 4 | Identificar aplicaciones de anticipos en `lc_expediente_factura_proveedor`. | Añadir `anticipoAplicado` por partida desde `es_anticipo_aplicado`, conservando los campos previos. Diferenciar pago, aplicación de anticipo y ajuste aun cuando coexistan. No inferir una salida de dinero por la mera existencia del renglón ni clasificar un pago por la ausencia de movimiento. |
| 5 | Filtrar el trabajo pendiente sin reasignar expedientes. | En `lc_alertas_embarques` añadir filtros combinables para «sin responsable activo identificado» y «sin bloqueos técnicos de cierre». Restringir el primero a perfiles con visibilidad del equipo. Incluir únicamente cierres evaluados con lista de bloqueos vacía en el segundo, incluso si no hay otras alertas. Devolver conteos consistentes con filtros y páginas. |

En la vista previa distinguir **bloqueos del ERP**, **observaciones para revisar** y **datos que no se pudieron comprobar**. Conservar la revisión de las observaciones en el acuse de la decisión. Un dato desconocido no equivale a un control aprobado. Mantener los detalles de ventas, costos y anticipos en los perfiles con acceso financiero. Las observaciones no sustituyen la validación del ERP ni autorizan un cierre masivo.

El control FCL merece además una corrección de la regla compartida. La [validación vigente](../drizzle/migrations/0137_fix_0136_sql_guards.sql) comprueba FCL en `tipo_carga` y la [captura de ruta marítima](../src/features/embarques/components/stepDatosRuta/StepDatosRutaMaritimo.tsx) lo identifica por servicio. Probar primero el alcance sobre cierres manuales y automáticos, incluidos históricos con servicio vacío, antes de cambiar la condición global. El aviso MCP se puede entregar de forma independiente. Mantener intactos los cierres históricos.

Para la reapertura, contrastar la [consulta de alertas](../drizzle/migrations/0288_mcp_operaciones.sql) con el [registro de reapertura](../drizzle/migrations/0115_correcciones_auditoria_negocio.sql). Para anticipos, cubrir tanto la [consulta de Compras](../drizzle/migrations/0260_cxp_remesas.sql) como la [selección de campos de salida](../supabase/functions/mcp-librecarga/campos.ts). Añadir regresiones con las mismas restricciones de organización, rol y acceso que las consultas actuales.

## 1. Primera entrega con un embarque ya pagado

| Paso | Herramienta | Resultado esperado |
|---|---|---|
| Leer | `lc_consultar_embarque`, `lc_expediente_factura_proveedor`, `lc_alertas_embarques` | Distinguir el estado de pago, el de aprobación y los requisitos de cierre. Identificar pagos y vínculos existentes. |
| Preparar | Nueva `lc_preparar_operacion_embarque` | Preparar una sola acción por folio. Mostrar empresa, folios, moneda, importes, impacto, bloqueos y responsable de decidir. Devolver solicitud, revisión y vencimiento. |
| Reaprobar | Nueva `lc_reaprobar_factura_proveedor` | Aceptar únicamente una compra vigente ya pagada, con saldo cero, vínculo verificado y aprobación pendiente por una corrección comprobable. Conservar pago y movimiento. |
| Comprobar | `lc_estado` ampliada y nueva lectura del expediente | Recuperar el acuse y validar los mismos identificadores, importes y fechas. Si la respuesta se pierde, recuperar el resultado antes de continuar. |
| Preparar el cierre | `lc_preparar_operacion_embarque` con acción de cierre | Obtener una revisión nueva después de la aprobación. Mostrar requisitos operativos, advertencias documentales, saldos y efecto sobre edición y comisiones. |
| Cerrar | Nueva `lc_cerrar_embarque` | Con autorización propia y requisitos vigentes, ejecutar el cierre ordinario y devolver el acuse. Verificar el estado Cerrado con `lc_consultar_embarque`. |

La preparación guarda la solicitud sin modificar el expediente. Si la operación ya quedó resuelta, informar el resultado observado y evitar una segunda ejecución. La aprobación de compras y el cierre son decisiones independientes. La validación actual del cierre comprueba deuda y puede estar en verde con una aprobación pendiente. Para este piloto se propone detener el cierre por MCP si sigue pendiente la reaprobación de la compra corregida. Conservar los criterios vigentes de la web.

### Implementación y permisos

- Usar el patrón de autorización individual de [0271](../drizzle/migrations/0271_permiso_mcp_rep.sql) y [PermisoRepMcp](../src/features/tesoreria/components/mcp/PermisoRepMcp.tsx). Crear permisos específicos para reaprobar, cerrar y, en la segunda entrega, vincular. Empiezan apagados, se pueden revocar y caducan con la conexión. Cada renovación requiere habilitarlos de nuevo. Conservar los permisos fiscales y los perfiles de lectura actuales.
- Resolver usuario, organización activa, vigencia y rol desde la conexión en el servidor al preparar y al ejecutar. Exigir conjuntamente el permiso de la conexión y el del ERP. Para OAuth exigir también el alcance correspondiente. Si falta identidad verificable o el cliente carece de confirmación humana por acción, mantener la decisión en LibreCarga. Una frase incluida por el asistente o un documento es insuficiente para acreditar consentimiento.
- En [mcp-librecarga](../supabase/functions/mcp-librecarga/) cubrir catálogo, llamada, validación estricta, errores, privacidad y acuses tanto con clave como con OAuth. Comprobar que una llamada directa sin permiso también se rechace. Marcar las decisiones como escrituras sensibles. Mostrar al titular sus capacidades efectivas y la causa de cada bloqueo sin exponer credenciales ni datos bancarios completos.
- Reutilizar las reglas de [aprobación](../drizzle/migrations/0119_cxp_alcance_aprobacion_edicion.sql) y [cierre](../drizzle/migrations/0206_auditoria_r3_seguridad_rls_y_operacion.sql). La conexión de servicio MCP carece de sesión web. Extraer la lógica común necesaria en funciones internas con actor y empresa verificados por cada canal. Preservar contratos web, controles de rol, permisos sobre márgenes y comportamiento automático existente. Revisar dependencias de identidad en funciones y disparadores antes de habilitar escrituras.
- Usar una migración Drizzle nueva. Las [solicitudes bancarias](../drizzle/migrations/0220_mcp_solicitudes.sql) exigen cuenta. Guardar las solicitudes operativas en un registro privado sin cuenta ficticia. Integrar su seguimiento en `lc_estado` y [`lc_mis_solicitudes`](../supabase/functions/mcp-librecarga/solicitudes.ts) mediante una familia operativa con folio de embarque. Conservar el requisito de cuenta en las familias bancarias. Excluir las operaciones sin cuenta cuando se filtre por banco y proteger las solicitudes ajenas.
- Asociar cada solicitud a conexión, actor, empresa, acción, identificadores, motivo, versión y clave única de intento. Proponer vigencia máxima de 30 minutos limitada por el acceso. Recalcular el estado bajo bloqueo antes de decidir. Para el cierre incluir costos, documentos, facturas, aplicaciones, pagos, validaciones y comisiones relevantes. Un cambio concurrente exige nueva revisión.
- Efectuar cada decisión y guardar su acuse en una misma transacción. Registrar canal, hora, actor, estado anterior y posterior. Ante doble envío devolver el primer acuse. Rechazar la reutilización de una clave con datos distintos. Consultar eventos contables por separado y distinguir envío en LibreCarga de recepción comprobada en LibrePaq. Conservar el estado del puente.

**Criterio de salida.** En el laboratorio, una compra pagada con aprobación pendiente vuelve a quedar aprobada, conserva un solo pago y el mismo movimiento, y el embarque se cierra una vez tras otra confirmación. El cierre conserva la foto financiera, el bloqueo de edición y el tratamiento ordinario de comisiones. Revisar cualquier incidencia de recálculo sin ejecutar otro cierre.

## 2. Vincular un costo a una compra ya pagada

Añadir la acción de vínculo a la preparación y la herramienta `lc_vincular_costo_proveedor`. La reasignación de compras por ajuste y los vínculos bancarios resuelven operaciones distintas.

1. Confirmar que el embarque esté abierto, que la compra y el costo sean del mismo expediente, organización, proveedor y moneda, y que el subtotal completo corresponda al costo libre. Requerir identificadores exactos y respaldo documental. Detenerse ante coincidencias ambiguas, parciales o múltiples.
2. Si el vínculo ya existe, devolver «ya vinculado» y conservar la aprobación actual. Si falta, registrar únicamente la relación. Conservar partidas documentales, impuestos, subtotal, total, saldo y pagos. Verificar que el costo se cuente una sola vez.
3. Respetar el cambio de aprobación a pendiente que produce la edición de conceptos. Mostrarlo antes de autorizar y solicitar la reaprobación sobre la nueva versión. Comprobar la bitácora y los efectos sobre los avisos contables.

**Criterio de salida.** Probar una compra con cinco partidas originales y un solo vínculo. Comprobar que repetir la operación tras la reaprobación conserve las cinco partidas, la aprobación y los identificadores originales del pago y del banco.

## 3. Cargo anterior a la emisión de dos compras

[AG06](../drizzle/migrations/0260_cxp_remesas.sql) exige que la compra se haya emitido a más tardar en la fecha del cargo. Un cargo previo puede corresponder a un anticipo. La coincidencia de la suma es insuficiente para decidirlo.

1. Usar las consultas actuales de banco, remesas y compras. Comprobar documento bancario verificado, versión, cargo, remanente, proveedor, referencia, anticipo, pagos y movimientos preexistentes. Si falta evidencia, solicitar el desglose del proveedor, la fecha de aplicación y el soporte del tipo de cambio que corresponda.
2. Si se confirma un anticipo, proponer `lc_preparar_aplicacion_anticipo_proveedor` con un cargo y el reparto completo. La decisión humana corresponde a Compras o Tesorería en LibreCarga. Reutilizar las reglas de [anticipos y aplicaciones](../drizzle/migrations/0153_correcciones_auditoria_116.sql). Registrar un anticipo ordinario genera un movimiento. Primero identificar si ya existe y detenerse ante cualquier riesgo de duplicación.
3. Al autorizar, comprobar versión, periodo abierto, pausa exigida, saldo disponible y fechas documentadas. Aplicar a cada compra en fecha igual o posterior a su emisión y al anticipo. Preservar los controles de sobregiro. Comprobar que el reparto sea íntegro o se revierta en su totalidad.
4. Leer saldos, aplicaciones, movimiento único y acuse. El registro de aplicaciones puede activar el autocierre en «Por liquidar». Releer el embarque antes de proponer cualquier cierre adicional.

**Criterio de salida.** Con respaldo suficiente, un solo egreso, dos aplicaciones, saldo correcto por compra y remanente bancario correcto. Sin respaldo o con referencia ambigua, ninguna modificación. Mantener fuera del alcance transferencias, cambios de fechas, cancelaciones fiscales, cierres forzados, reaperturas, borrado y fusión.

## Pruebas y publicación

| Etapa | Comprobaciones que deben pasar antes de avanzar |
|---|---|
| Acceso | Clave y OAuth, permiso apagado, revocación, renovación, cambio de rol o empresa, lectura limitada, rechazo de llamadas directas y aislamiento de acuses. |
| Decisiones | Revisión caducada, dos sesiones concurrentes, reintento, respuesta perdida, transacción fallida, factura cancelada, saldo pendiente, cierre previo y autocierre. Comparar resultados web y MCP. |
| Integridad | Datos sintéticos, mismos pagos y movimientos, sin sobreasignación, importes e impuestos intactos, efectos contables esperados, comisiones sin duplicación y estado del puente sin cambios. |
| Regresión | Suite de escritura separada del [laboratorio de lectura con 120 casos](../scripts/puente/mcp-lectura/README.md). Mantener sus controles de ausencia de escrituras de negocio. Ejecutar pruebas específicas por etapa y la regresión completa para la entrega. |
| Entrega | Ejecutar `bun run ci:local` antes del primer push y de cada corrección de código. Verificar CI de la revisión exacta. Documentar catálogo, permisos y ejemplo de acuse. Desplegar únicamente con autorización mediante Lovable Cloud, con permisos desactivados. |

Verificar el catálogo en una sesión nueva, empezar con consultas y habilitar únicamente las facultades del piloto. Si aparece una discrepancia, revocar los permisos nuevos, recuperar acuses y revisar el historial. Publicar el software, habilitar una conexión y decidir sobre un expediente real son actos separados.

Tras una corrección comprobada, generar para Operaciones un texto breve con folio, qué se corrigió, si queda pendiente algún documento y si necesitan hacer algo. Omitir datos bancarios y enviar el texto a la persona para que lo revise y comparta.
