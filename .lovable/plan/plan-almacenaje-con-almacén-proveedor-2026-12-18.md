# Plan: almacenaje con almacén proveedor

## Objetivo

Agregar el almacenaje como un servicio cotizable, operable y facturable, desde la oportunidad y la solicitud de Pricing hasta el cierre financiero, incluyendo el portal del cliente.

## Alcance acordado

- El servicio lo ejecuta un **almacén proveedor**; LibreCarga coordina, cobra y paga, sin operar una bodega propia.
- Se podrá cotizar **independiente** o **agregado a un embarque marítimo, aéreo o terrestre**.
- La operación registrará **fechas estimadas y reales de ingreso y salida, días de estadía y cargos**. No llevará existencias, ubicaciones, SKU, conteos ni inventario.
- El cliente verá sus servicios de almacenaje en el portal y podrá **solicitar la salida**. Al no manejar existencias, la primera etapa sólo admitirá la salida total del servicio, no salidas parciales por piezas o tarimas.
- Los cargos adicionales se podrán cotizar y cobrar como conceptos, pero no se construirán flujos operativos de etiquetado, reempaque, picking, kitting o control de calidad.

Quedan fuera de esta etapa: WMS, layout, LPN, FIFO/FEFO/LIFO, conteos cíclicos, mermas, cuarentenas, Depósito Fiscal, Cartas Cupo, pedimentos A4/G1, integraciones EDI/API con el almacén, KPIs de inventario y generación automática de Carta Porte.

## Situación actual confirmada

- Pricing y las tarifas de respuesta sólo admiten Marítimo, Aéreo y Terrestre.
- Las cotizaciones ya separan costos y conceptos de venta, conservan versiones, autorizan margen y crean handover.
- Los conceptos operativos ya alimentan proformas, facturas, cuentas por cobrar y cuentas por pagar.
- El catálogo de proveedores ya contempla el tipo **Almacenes**.
- El portal ya limita embarques, cotizaciones y facturas a los clientes ligados al usuario; no tiene una sección de almacenaje.

## Flujo funcional

```text
Oportunidad
  → Solicitud de Pricing
      → Almacenaje independiente
      → Transporte + almacenaje agregado
  → Pricing responde una o varias opciones
      → Agregar más tarifas después de responder
      → Re-cotizar conservando la versión anterior
  → Comercial elige la opción y genera la cotización
  → Autorización de margen y aceptación, según las reglas actuales
  → Handover
  → Operaciones confirma ingreso real
  → Estadía en almacén proveedor
  → Cliente solicita salida desde el portal
  → Operaciones confirma fecha de salida
  → Sistema propone días y cargos reales
  → Operaciones/Finanzas confirma cargos
  → Proforma → aceptación → factura
  → Conciliación de CxC/CxP
  → Cierre de la operación
```

## Implementación en orden

### 1. Pricing y tarifas de almacenaje

1. Agregar **Almacenaje** como servicio independiente y el selector **Agregar almacenaje** dentro de solicitudes marítimas, aéreas y terrestres.
2. Solicitar únicamente los datos necesarios para cotizar: mercancía, peso/volumen o tarimas, fecha estimada de ingreso, fecha estimada de salida y notas para el almacén. No pedir campos de ruta, contenedor, Incoterm o transporte cuando el servicio sea independiente.
3. En la respuesta de Pricing permitir varias opciones de almacén proveedor con:
   - proveedor y vigencia;
   - tarifa de almacenaje, moneda, unidad de cobro y periodicidad diaria, semanal o mensual;
   - mínimo de cobro;
   - maniobras de ingreso y salida;
   - otros cargos y notas.
4. Si la solicitud incluye transporte y almacenaje, exigir al menos una opción para cada servicio antes de marcarla como respondida. Comercial podrá elegir una combinación y generar una sola cotización.
5. Conservar el comportamiento actual de **agregar tarifas después de responder**, **Re-cotizar**, historial de versiones, SLA hábil, permisos y notificaciones. Las instantáneas de versiones incluirán las tarifas de almacenaje.

### 2. Cotización y handover

1. Precargar la opción seleccionada en el asistente, mostrando almacén, fechas estimadas y desglose de cargos.
2. Guardar los costos del proveedor y los conceptos de venta con las reglas actuales de moneda, IVA, utilidad y autorización de margen. No sumar monedas distintas ni exponer costos internos en el PDF o portal.
3. En el PDF mostrar las fechas estimadas, periodicidad y cargos de venta del almacenaje; conservar la tarifa y vigencia seleccionadas como referencia.
4. Reutilizar la autorización, aceptación y programación manual de handover ya existentes, incluidas las tarifas futuras.
5. Al pasar a handover:
   - **independiente:** crear una operación de almacenaje con su propio folio;
   - **agregado:** vincular el almacenaje a la operación de transporte creada desde la misma cotización.
6. Evitar duplicados al reintentar aceptación o handover y conservar la trazabilidad solicitud → cotización → operación.

### 3. Operación diaria

1. Agregar una sección **Almacenaje** en el detalle operativo y un filtro para localizar servicios independientes o vinculados.
2. Mostrar proveedor, fechas estimadas y reales, días de estadía, estado de salida y cargos. El cliente no podrá editar estos datos desde el portal.
3. Operaciones confirmará el **ingreso real** antes de iniciar el cálculo de estadía. Al confirmarlo, la operación quedará visible como mercancía en almacén.
4. Al recibir una solicitud de salida, notificar al coordinador responsable mediante las notificaciones internas existentes.
5. Operaciones podrá confirmar la fecha de salida o rechazar la solicitud con motivo. Al confirmar la salida se cerrará la estadía; no se permitirá una segunda solicitud abierta para el mismo servicio.
6. Registrar cada cambio en la bitácora con usuario, fecha, valores anteriores y nuevos.

### 4. Cargos, proforma y cierre

1. Calcular los días naturales en fechas de negocio de México: **salida − ingreso + 1 día**, con un mínimo de un día.
2. Proponer el cargo de estadía sin cambiar silenciosamente la cotización aceptada:
   - diario: días × tarifa;
   - semanal: semanas iniciadas × tarifa;
   - mensual: periodos de 30 días iniciados × tarifa;
   - aplicar el mínimo de cobro al subtotal de estadía;
   - mantener maniobras y cargos adicionales como conceptos separados.
3. Mostrar el cálculo antes de guardarlo. Un usuario operativo autorizado confirmará los importes reales; cualquier cambio de venta respetará las validaciones de margen, moneda, IVA y los candados financieros vigentes.
4. Reutilizar los conceptos de costo y venta de la operación para proformas, facturas, CxC, CxP, conciliación y utilidad. La factura del almacén proveedor se ligará a los costos correspondientes.
5. No timbrar ni enviar correos automáticamente: la proforma y el CFDI conservarán sus acciones y aprobaciones actuales.
6. Exigir salida real confirmada para cerrar el almacenaje. El cierre final seguirá validando documentos financieros, facturas, pagos y saldos con las reglas existentes.

### 5. Portal del cliente

1. Agregar la sección **Almacenaje** a la navegación del portal, con lista paginada y detalle.
2. Mostrar únicamente datos aptos para cliente: mercancía, almacén, fechas, días de estadía, estado de salida y conceptos de venta. Nunca mostrar costos, utilidad, facturas del proveedor ni datos de otros clientes.
3. Agregar **Solicitar salida**, con fecha deseada y comentario. La solicitud será para la salida total y requerirá confirmación de Operaciones.
4. Mostrar el estado y la respuesta de la solicitud; notificar al cliente por la campana existente cuando se confirme o rechace, sin activar correos nuevos.
5. Desde el detalle de un transporte con almacenaje agregado, enlazar a su sección de almacenaje sin duplicar la operación.

## Detalles técnicos

- Extender el modo de operación con **Almacenaje** y actualizar sólo las validaciones por modo necesarias; las reglas marítimas, aéreas y terrestres permanecerán intactas.
- Reutilizar `costeo_tarifas` y sus recargos para las respuestas de Pricing, agregando el vínculo al proveedor Almacenes y los campos específicos de unidad/periodicidad. Las reglas por modo impedirán mezclar campos de flete y almacenaje.
- Crear una entidad `almacenaje_servicios` para conservar los vínculos de Pricing, cotización y operación, proveedor, tarifa seleccionada, fechas estimadas/reales, regla de cobro y control de concurrencia.
- Crear `almacenaje_salidas` para solicitudes de salida total, con estado, fecha deseada, comentario, resolución, actor e idempotencia; sólo una solicitud abierta por servicio.
- Para el almacenaje independiente, reutilizar internamente una operación y sus conceptos financieros, pero presentarla como **Servicio de almacenaje**, no como embarque de transporte.
- Centralizar días, periodos iniciados, mínimos y redondeo en funciones puras del nuevo módulo `src/features/almacenaje`; usar `financialUtils` y las tasas de IVA existentes.
- Las mutaciones se harán por RPC con validación de organización, rol, propiedad del cliente, estado e idempotencia. El portal usará `current_user_client_ids()` y no tendrá escritura directa sobre operaciones, cargos o proveedores.
- Mantener RLS por organización y cliente, restricciones de tenant activo y permisos financieros actuales. Las lecturas del portal usarán listas explícitas de columnas.
- Dividir pantallas, servicios y reglas en archivos de máximo 200 líneas, con limpieza de efectos y paginación en listados.
- Cerrar el cambio de base con `db:postcheck`, espejos SQL y baseline regenerada en el mismo cambio.

## Validación y entrega

1. Pruebas unitarias para días inclusivos, semanas/periodos iniciados, mínimos, redondeo, monedas y salidas duplicadas.
2. Pruebas focalizadas de Pricing: independiente, agregado, tarifas adicionales posteriores, Re-cotizar y restauración de versiones.
3. Pruebas de integración para aceptación → handover → ingreso → solicitud de salida → cargos → proforma, tanto independiente como agregado.
4. Pruebas RLS entre organizaciones y entre clientes; verificar que el portal nunca devuelva costos internos ni permita confirmar su propia salida.
5. Recorrido en pantalla con datos sintéticos de Comercial, Pricing, Operaciones y Cliente, limpiando los datos de prueba al terminar.
6. Ejecutar localmente sólo pruebas focalizadas, lint/typecheck del alcance y las comprobaciones de base requeridas. Las suites completas de CI/RLS/E2E quedarán para GitHub Actions.
7. No publicar, desplegar a producción, cambiar versión/changelog, timbrar ni enviar correos sin autorización expresa.

## Criterios de aceptación

- Se puede cotizar almacenaje solo o junto con los tres modos de transporte.
- Pricing puede agregar opciones después de responder y Re-cotizar sin perder historial.
- La cotización y el PDF muestran fechas y cargos de almacenaje sin revelar costos.
- El handover crea o vincula una sola operación y conserva la trazabilidad completa.
- Operaciones registra ingreso y salida, y el sistema calcula cargos reales visibles antes de confirmarlos.
- El cliente consulta su almacenaje y solicita una salida total desde el portal.
- Proformas, facturas, CxC/CxP y cierre usan las reglas financieras existentes.
- No existe acceso cruzado entre empresas, organizaciones o clientes.
