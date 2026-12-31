# Conciliación bancaria e invoices extranjeras

Guía de Tesorería, Operaciones y Cuentas por pagar para el piloto. Las funciones de contabilidad y dictamen corresponden al despacho en LibrePaq. El cierre del servicio es independiente de la cobranza.

## Antes de empezar

1. Confirma la empresa en ambos sistemas. En la integración con LibrePaq comprueba el despacho y el inicio inclusivo de los datos. Por ejemplo, el 1 de enero permite revisar desde ese día. El filtro de mes sólo cambia lo que ves.
2. Comprueba con el despacho el banco, la terminación y la moneda de la cuenta en el catálogo de LibrePaq. La recepción del PDF requiere una cuenta identificada sin ambigüedad y un enlace autorizado. Puedes cargarlo aunque falte asignar el auxiliar contable. Antes de conciliar, el despacho debe confirmar el auxiliar y su divisa. Evita representar una cuenta en dólares con un auxiliar en pesos.
3. Identifica el último saldo conciliado y el inicio real del uso de LibreCarga. Conserva por separado cada diferencia de apertura con su soporte y responsable. Para las operaciones anteriores registra la evidencia bancaria en LibreCarga y pide al despacho el cotejo histórico en LibrePaq. Evita crear embarques, pagos o ajustes para completar un histórico incompleto.

## Un PDF para ambos equipos

1. En **Tesorería → Conciliación** selecciona cuenta y mes. Compara banco, terminación, divisa y fechas contra el PDF. Se admiten BBVA y Banco BASE en MXN y USD, con un máximo de 10 MB. Si el archivo está protegido, consigue una versión legible del banco.
2. Espera la comprobación local del archivo. Abre el original, comprueba empresa, banco, terminación, moneda y fechas y marca la confirmación. Elige **Guardar y compartir PDF**. LibreCarga comprueba el destino sin adjuntar el PDF. Si el destino está listo, guarda el original privado e inicia la lectura automática. El despacho recibe el documento y después las versiones de su lectura, incluso en pausa contable. La recepción documental no concilia movimientos ni genera pólizas. Evita importar también un CSV o Excel del mismo periodo.
3. En **Descargar PDF original** abre el archivo y compara contra **Revisar lectura**. Coteja todas las páginas, cuenta, fechas, saldos, totales y cantidades de cargos y abonos. Verifica que saldo inicial más abonos menos cargos sea igual al final. Dos errores opuestos pueden compensarse, por eso también se contrastan conteos y sumas por separado.
4. En BBVA revisa la segunda página si la portada carece de texto. El resumen puede compartir página con los primeros movimientos. En Banco BASE suma retiros, comisiones efectivamente cobradas e IVA. La comisión efectiva se calcula restando el descuento a la cobrada. Si ambas son iguales y el detalle no muestra movimientos, evita agregarlos. Los abonos incluyen depósitos e intereses pagados. Si falta el conteo impreso, cuenta por sentido directamente en el detalle del PDF.
5. Corrige la fecha, importe, sentido, concepto, referencia y página contra el original. Conserva dos renglones idénticos si ambos existen en el banco. Si faltan datos elige **Guardar borrador**. En un mes realmente vacío registra ceros, comprueba saldos y revisa todas las páginas. **Sin PDF** indica que falta el archivo.
6. Selecciona **Comprobar cifras** tras el cotejo. Verifica que la versión recibida por el despacho sea la última. La comprobación permite revisar las partidas y deja pendiente la decisión sobre cada vínculo.

| Situación | Acción y responsable |
|---|---|
| Lectura incompleta o demorada | Tesorería usa **Actualizar lista**, **Reintentar lectura** o **Capturar manualmente** sobre el mismo original. Si se agotaron créditos, avisa al administrador. |
| PDF sin guardar | Revisa cuenta, catálogo bancario y enlace con el despacho. Si se solicita actualizar LibrePaq, espera la actualización antes de volver a cargar el archivo. |
| Original privado guardado y entrega pendiente | Puedes revisar la lectura mientras esperas el acuse. Usa **Actualizar lista** o **Reintentar entrega** sobre el mismo documento. Evita volver a subirlo. |
| Acuse de una versión anterior | Compara la versión recibida por LibrePaq con la de LibreCarga. El acuse del original sólo confirma el PDF. Falta el acuse de la última lectura. |
| PDF recibido sin auxiliar | El despacho asigna el auxiliar correspondiente al banco y la moneda y decide cuándo incorporar los movimientos a conciliación. Conserva el mismo PDF. |
| Suspensión técnica o revocación | El administrador debe comprobar empresa y destinatario antes de restablecer el vínculo. Conserva la pausa contable. |
| Archivo repetido o extracto solapado | Abre el original y compara la secuencia. Aclara el traslape antes de confirmar, incluso si el segundo archivo tiene otro nombre. |
| Selección equivocada antes de comprobar cifras | Usa **Retirar PDF**, explica el error y confirma. Comprueba el acuse de retiro antes de cargar el documento correcto. El motivo permanece en LibreCarga. La retirada conserva el historial y cualquier original que ya se hubiera entregado. |
| PDF comprobado o movimientos previos por CSV | Pide al despacho revisar las aplicaciones y el soporte previo. El retiro de un borrador nunca sustituye movimientos contabilizados. |
| Otra persona guardó primero | Actualiza, abre la versión vigente y vuelve a cotejar tus cambios. Si ya hay aplicaciones o el periodo está cerrado, detente y pide revisión al despacho. |

## Decidir cada cruce

- En **Detalle** documenta la naturaleza, el soporte y la explicación. Marca aclaración si falta evidencia y asigna el seguimiento al responsable. **Seleccionar exactas** prepara la selección. **Confirmar selección** exige coincidencia única en ambos sentidos por cuenta, moneda, sentido, importe, fecha y referencia no vacía. Revisa individualmente diferencias, parciales y fechas cercanas.
- Busca primero el cobro o pago existente. Vincularlo conserva saldos y cartera. Para una remesa distribuye el importe entre las aplicaciones correctas y explica cualquier residual. Si te equivocas, justifica la reversión del vínculo. El asiento y el pago requieren su propia corrección autorizada.
- En cobros, contrasta cliente, facturas, parcialidades, fecha de abono y REP si corresponde. El vínculo no emite un complemento. Si la entrada es préstamo, aportación o reintegro, documenta su soporte específico. En un traspaso identifica ambos extremos y la paridad aplicable.
- En salidas distingue factura, invoice extranjera, comisión, IVA, anticipo, activo, impuesto, préstamo, traspaso u otra operación. La falta de XML deja abierta la revisión fiscal. Registra por el circuito autorizado solamente los movimientos que realmente falten. Un movimiento nuevo sí puede cambiar saldos.

## Cobros agrupados de clientes

En **Estado bancario original**, abre el detalle de un abono. Compara el pendiente del PDF con lo disponible en el auxiliar. Si el PDF queda en cero y sobran centavos en el auxiliar, todavía hay una diferencia. Conserva el aviso del cliente y verifica cada factura antes de elegir el tratamiento.

1. **Identifica el grupo.** Revisa el cliente, la cuenta, la moneda y las fechas de pago. Cada lote cuenta una vez. La búsqueda muestra hasta cinco opciones y avisa si alcanzó un límite. Si dos depósitos tienen el mismo importe, comprueba las referencias de ambos. Sin desglose suficiente, registra el motivo y elige **En aclaración**. Si hay un lote pendiente por cobros de reemplazo, revísalo primero desde el auxiliar.
2. **Guarda el soporte.** Selecciona los movimientos y abre **Expediente del depósito**. Puedes usar **Extracto bancario y REP** sin aviso del cliente cuando los cobros completos del mismo cliente, cuenta y moneda suman exactamente el abono. Compara la fecha de pago de cada REP con la del depósito. Se admiten hasta dos días naturales antes o después, incluso si la remesa incluye varias fechas. Cada pago debe coincidir con la fecha de su propio movimiento. Adjunta el extracto y el desglose de los REP timbrados por factura en un PDF de hasta 4 MB. Coteja el ordenante, la referencia y los importes y documenta las diferencias de fecha. El sistema revisa los REP al guardar y al confirmar. El aviso ordinario conserva el requisito de la misma fecha. Si cambia la lectura del estado, vuelve a cotejar. Vincular cobros existentes conserva las fechas y los REP originales.
3. **Coteja los CFDI.** Para la serie histórica sin prefijo de Elogistix, los folios anteriores al 950 se revisan en el detalle de Facturación. Contabilidad obtiene el XML 4.0 de hasta 1 MB desde la Bóveda, el SAT o el emisor anterior. Verifica la vigencia ante el SAT y revisa todas las páginas desde la emisión hasta el corte. Guarda primero el ingreso y después cada comprobante relacionado. Si hay relaciones pendientes, indícalo y repite el cotejo del ingreso cuando se hayan completado. Un respaldo incompleto no permite concluir que falta un REP.
4. **Revisa cualquier exceso.** Si el lote supera el depósito, documenta en el expediente el importe bancario con cargo al lote. Antes de confirmar la distribución, abre **Corregir lote mayor al depósito**. Elige la factura sustentada por el aviso, identifica el cargo ignorado si corresponde y usa **Ver corrección sin guardar**. Compara banco, ajuste y cartera. Se requiere periodo abierto, envío contable pausado, soporte vigente y comprobantes compatibles. La confirmación corrige la aplicación seleccionada y vincula el depósito en una misma operación. Un cargo ignorado sigue afectando el saldo hasta su neutralización autorizada.
5. **Distingue propuesta y aplicación.** Conservar el saldo o proponer una bonificación deja la diferencia abierta en cartera. Para un CFDI externo, el flujo permite cotejar una NC ya emitida y autorizar por separado su aplicación al concepto original. Evita volver a emitirla. Ante una respuesta incierta, revisa primero el historial del depósito, los comprobantes y el saldo.

El cierre requiere comprobar las cuatro cifras por separado. Revisa el pendiente de la línea, la disponibilidad del auxiliar, el saldo de la factura y la suma de los comprobantes vinculados. Ante una corrección indebida, conserva el expediente, detén nuevas aplicaciones y revisa las dependencias con Contabilidad antes de autorizar una compensación.

## Servicio, costo y dictamen

- **Embarque → Documentos**. Guarda la fecha efectiva del último compromiso del servicio contratado con su soporte. En **Reportes → Cierre mensual → Margen operativo por término del servicio** revisa el mes, los faltantes de fecha y los importes pendientes. Separa factura, cobro, banco y REP. Compara el periodo de la póliza en LibrePaq. No cambies las fechas para forzar coincidencia.
- **Cuentas por pagar → Factura del proveedor → Documentos**. Adjunta la invoice extranjera aun sin UUID. Captura el país, identificación fiscal disponible, referencia, beneficiario, servicio y soporte. Comprueba moneda, tipo de cambio, comisiones y distribución entre embarques. Compara estimado, cubierto y pendiente por concepto. Si existía una provisión, el contador debe revisar su reducción o reversión antes de aprobar otra compra.
- El despacho compara el PDF y las referencias en LibrePaq, revisa vigencia, UUID y póliza previa, y decide el registro contable. Una invoice con soporte y aprobación contable puede quedar con dictamen fiscal pendiente. Ese pendiente bloquea el cierre fiscal. Una coincidencia de folio por sí sola no justifica cancelar o revertir.
- Antes de terminar el mes revisa, por cuenta y moneda, movimientos pendientes, diferencias de apertura y cierre, documentos sin acuse y dictámenes sin resolver. Registra la causa, el responsable y el siguiente paso de cada diferencia.

## Consultar y preparar con MCP

En **Mis accesos MCP en esta empresa** crea un acceso de consulta o de consulta y preparación. Usa la clave sólo en la configuración privada del cliente MCP. Revoca el acceso al dejar de necesitarlo. Cada ERP administra sus propios permisos y claves.

Abre la propuesta en el ERP correspondiente. Confirma empresa, cuenta, beneficiario, soporte, moneda, tipo de cambio, importe y efecto. Abrir el enlace o responder al asistente deja la propuesta pendiente. La confirmación válida se realiza en la pantalla del ERP. Tras una interrupción consulta **Mis propuestas recientes de esta cuenta** y revisa el acuse antes de volver a intentar. Si cambió la versión, el saldo o el permiso, solicita una nueva revisión. Un acuse de LibreCarga acredita su propia operación. Comprueba por separado lo que recibió LibrePaq.

## Ensayo y recuperación técnica

Usa bases y documentos ficticios. Desde LibreCarga con LibrePaq en la carpeta hermana ejecuta `node scripts/puente/local-replay-direct.mjs --plan` y luego `node scripts/puente/local-replay-direct.mjs --run --conciliacion-2027`. El indicador local `VITE_CONCILIACION_2027=true` se reserva para el laboratorio. El acceso del piloto en producción se verifica por empresa y permisos de servidor.

Ante una incidencia detén la función afectada, protege los acuses y documentos y verifica ambos extremos antes de reintentar. Antes de volver a una pantalla de importación anterior impide la creación de movimientos duplicados. Conserva las revisiones, vínculos y reversos. El modo de pausa contable permite seguir compartiendo estados. Para interrumpir también la entrega documental se requiere suspensión técnica o revocación.
