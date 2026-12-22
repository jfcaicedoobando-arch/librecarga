# Conciliación bancaria e invoices extranjeras

## Alcance del laboratorio

La versión de 2027 agrega una bandeja separada del auxiliar de LibreCarga. LibrePaq revisa la conciliación contable y el dictamen fiscal en su propia empresa. La carga histórica de 2026 puede estar incompleta. Conserva como diferencia por investigar los saldos de apertura sin soporte. No crees embarques ni ajustes para cuadrarlos por la fuerza.

## Guía de Tesorería

1. En Tesorería, abre Conciliación y selecciona la cuenta real del estado. Compara la terminación de la cuenta, moneda, primer día, último día, saldo inicial y final con el PDF bancario. El archivo estructurado no siempre incluye esa identificación. Verifica que saldo inicial más abonos menos cargos dé el saldo final.
2. Selecciona el CSV o XLSX de BBVA de hasta 8 MiB y 5,000 movimientos. Revisa el periodo, número de filas, cargos, abonos y las filas sin importe. **Guardar evidencia** conserva el original y las líneas, sin crear movimientos de saldo, pagos ni pólizas. El detalle permite descargar el original. Conserva el PDF bancario y cualquier versión corregida en el expediente de origen.
3. Revisa **Estado bancario original** por cuenta y mes. La repetición del mismo archivo conserva las ocurrencias de filas idénticas. Si el banco cambió una leyenda, referencia o importe, revisa la posible duplicidad antes de aplicar. No mezcles fragmentos solapados con filas idénticas sin revisar la secuencia y los saldos.
4. En **Detalle** registra naturaleza, soporte y explicación. Marca aclaración si falta evidencia. Para resolverla documenta el motivo, desmarca la casilla y guarda antes de vincular.
5. Compara las propuestas con la contraparte y el comprobante. **Seleccionar exactas** prepara una selección. **Confirmar selección** vincula solo coincidencias únicas por cuenta, moneda, sentido, importe, fecha y referencia no vacía. Revisa individualmente cualquier duda. Un vínculo en esta bandeja no cambia el estado de cobro, el REP ni el saldo del auxiliar.
6. Si una orden cubre varias facturas, identifica primero los pagos ya capturados. En el detalle distribuye el importe, comprueba lo que queda por aplicar y confirma la distribución de esa sola línea. Trata las comisiones separadamente. Si te equivocas, abre la línea, escribe una justificación nueva y revierte sólo el vínculo incorrecto. El registro inverso conserva el anterior.
7. Para una entrada comprueba cliente, factura, parcialidad y REP cuando corresponda. Si es un préstamo, traspaso, reintegro o aportación, conserva su propio soporte. Para una salida identifica primero la operación. Revisa anticipos, activos, impuestos, préstamos y pagos a terceros. La ausencia de XML por sí sola no resuelve el tratamiento fiscal.
8. Si falta un movimiento en libros, solicita su registro por el proceso autorizado de pago, cobro o movimiento manual. Verifica antes que no exista en otra fecha. La captura manual tradicional sí puede cambiar saldos.

## Cuentas por pagar y despacho

- En la factura del proveedor extranjero sin UUID abre **Documentos**. Adjunta el PDF mediante el control existente. Captura el país, identificación fiscal, beneficiario, referencia de transporte, terminación efectiva del servicio y evidencia de entrega. Registra la orden, las comisiones y el reparto por embarque. Cada guardado crea una versión.
- Usa la fecha de terminación del servicio para revisar el margen operativo. Distingue la emisión de la invoice, la fecha contable, el pago bancario y la captura en el sistema. El piloto conserva esta fecha para revisión. La actualización integral de los reportes de utilidad queda pendiente.
- El siguiente evento ordinario compatible del puente puede incluir la fecha de servicio, versión y estado documental de la compra o los identificadores e importes de aplicaciones del pago o cobro. No reenvía eventos ya procesados ni transmite el archivo bancario. El PDF de proveedor sigue su canal privado existente.
- En LibrePaq el despacho revisa la propuesta, la póliza y el dictamen. Sigue la guía del mismo nombre en el repositorio de LibrePaq. La bandeja contable requiere las líneas bancarias en LibrePaq. La conciliación entre auxiliares no reemplaza la comparación de los saldos de cada ERP con el estado bancario.

## Reproducción y reversibilidad

Usa worktrees hermanos llamados LibreCarga y LibrePaq, dependencias de cada lockfile, Docker local, imágenes de prueba del puente y Chromium de Playwright. Desde LibreCarga ejecuta `node scripts/puente/local-replay-direct.mjs --run --conciliacion-2027`. Este ensayo crea dos proyectos PostgreSQL 17 desechables con Auth, REST y Storage en una red interna, aplica los dos historiales, ejecuta pruebas SQL con reversión y prueba los paneles en Chromium con identidades sintéticas. Comprueba los registros en las bases y retira los contenedores de la ejecución. No necesita sesiones reales, archivos de clientes ni credenciales de producción.

Para una sesión interactiva se requiere `VITE_CONCILIACION_2027=true` y una URL Supabase local. La migración Drizzle 0217 sólo está admitida en la reconstrucción aislada. No usar este ensayo para desplegar. Para descartar el piloto termina el laboratorio o restaura una copia local previa. Si se conserva la base, detén importaciones antes de retirar la bandera porque el flujo anterior puede crear movimientos. Conserva todo vínculo y reversión.

## Antes de publicar

Validar permisos por perfil con ambas aplicaciones completas, recepción de archivos reales aprobados, solapamientos de extractos, topes de tamaño HTTP y retención del original. Probar también pólizas y comprobantes de distintos meses, conciliaciones agrupadas, reenvío y reversión en el puente completo y aprobación del despacho. Reconciliar los saldos iniciales y todos los movimientos pendientes. La captura de órdenes, notas y soportes adicionales es por referencia. No hay OCR de estados PDF, generación automática de REP ni transferencia masiva de históricos.
