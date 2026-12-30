# LibreCarga y LibrePaq · Guía de operación

Esta entrega se validó con empresas sintéticas. La activación en la nube requiere autorización posterior. Cada alta comienza pausada. La sincronización genera propuestas separadas del diario y las decisiones se toman en LibrePaq con la identidad del contador.

- [Históricos mensuales, cruce documental y validación aislada](historicos-mensuales.md)
- [Correcciones de cierre y matriz AF-01 a AF-15](regresion-15.md)
- [Integridad de la integración y pruebas A01 a A17](regresion-17.md)
- [Correcciones de los 19 hallazgos y pasos de verificación](regresion-19.md)
- [Reauditoría y correcciones de los 11 hallazgos](regresion-11.md)
- [Evidencia de la ronda de 11](resultado-regresion.json)
- [Matriz de cobertura inicial](validacion.md)
- [Pruebas de navegador y datos ficticios](localhost.md)
- [Preparación y ejecución del laboratorio](../../scripts/puente/README.md)
- [Definición de los eventos de origen](../../supabase/functions/librepaq-sync/contract.ts)

El repositorio LibrePaq incluye el contrato HTTP y las reglas de recepción en `docs/api-librecarga-v1.md`. Ambos proyectos contienen el mismo contrato TypeScript. El laboratorio comprueba que las dos copias coincidan.

## Responsabilidades

| Función | Responsable |
| --- | --- |
| Registrar operaciones, respaldos fiscales, cobros, pagos, cuentas, asignaciones y bajas | LibreCarga |
| Capturar cambios, materializar una instantánea, entregar y recuperar acuses | LibreCarga |
| Custodiar los comprobantes vinculados, generar partidas, revisar y autorizar pólizas | LibrePaq |
| Determinar el importe de apertura faltante, resolver excepciones y cerrar periodos | Contador en LibrePaq |
| Investigar diferencias, consultar acuses e iniciar reintentos | Administración o contabilidad desde LibreCarga |

## Activación gradual después de la autorización

1. Guardar los respaldos de ambos proyectos e identificar las versiones de código, PostgreSQL y migraciones de cada instalación. Revisar previamente el procedimiento del laboratorio. Los ajustes de compatibilidad históricos de los instaladores locales sólo se usan en pruebas.
2. Instalar primero en LibrePaq las migraciones pendientes de la serie `20261227000001` a `20261227000028`, en orden de archivo. La serie pasa de 15 a 17. La 05 deja las empresas desactivadas e invalida vínculos y códigos previos. Las versiones 06 a 14 cubren recepción, fecha de reversión, Bóveda, aperturas, REP agrupados, ajustes y bajas repetidas. Las versiones 15, 17, 18 y 19 validan CFDI y cuentas de enlace, fechas, excepciones vigentes y aplicaciones de comisiones. Las versiones 20 y 21 protegen el diario y los cambios de concepto. Las versiones 22 a 24 cotejan auxiliares, vinculan las bajas de otro mes y validan las aperturas por tercero. Las versiones 25 a 27 separan los permisos de plataforma, agregan la supervisión y verifican la vigencia de la conexión bajo bloqueo. La 28 valida cobros y pagos y conserva el rubro de cada partida integrada. Para pólizas previas usa la clasificación disponible al migrar. Cotejar los auxiliares antes de cambiar equivalencias. Publicar la función `librecarga` con su entrada de `supabase/config.toml` y después la interfaz de LibrePaq. Verificar que el bucket `librecarga-pdf` sea privado.
3. Verificar primero la 0156 de crédito y después instalar en LibreCarga las migraciones pendientes de [0157](../../drizzle/migrations/0157_librepaq_integracion.sql) a [0177](../../drizzle/migrations/0177_librepaq_pendientes_cierre.sql) por el flujo Drizzle aprobado. Instalar juntas 0162 a 0165, pues la última conecta los lectores de apertura y REP a la fuente. Instalar 0166 a 0176 en orden antes de reanudar la cola. Las copias en `scripts/ci/drizzle-history` sirven exclusivamente al replay de CI. Verificar que existan `pg_cron`, `pg_net` y Vault antes de instalar 0157. Después de aplicar [0283](../../drizzle/migrations/0283_librepaq_cadencia.sql) y [0290](../../drizzle/migrations/0290_librepaq_tandas.sql), confirmar en `cron.job` un único `librepaq-sync` con intervalo `20 seconds` y espera HTTP de 120 segundos.
4. En el servidor de origen, establecer `LIBREPAQ_URL` al endpoint HTTPS de LibrePaq terminado en `/functions/v1/librecarga`, sin añadir `/v1`. En Vault del origen, `librepaq_sync_url` apunta al endpoint HTTPS del propio proyecto terminado en `/functions/v1/librepaq-sync`. Cada proyecto conserva sus credenciales. Evitar secretos en variables `VITE_*`, bitácoras y archivos de la aplicación.
   - El programador contable necesita `librepaq_cron_secret` en Vault. Conservar las instalaciones que ya usan el `CRON_SECRET` del servidor. Desde 0281 y con `librepaq-sync` actualizado, una instalación sin clave puede generar dentro de Vault una clave exclusiva con prefijo `lp1_` y 32 bytes aleatorios en hexadecimal minúsculo. Validar antes el destino exacto del proyecto y las empresas activas. El servidor sólo envía la huella a `lp_cron_authorized`. Nunca copiar claves de otros trabajos ni mostrarlas en diagnósticos.
   - Una ejecución con `0 rows` en el cron contable no envió solicitudes. Revisar la existencia de ambas entradas de Vault y el estado de la conexión. Verificar dos ciclos con contacto, avance de los acuses y pólizas coincidentes. No activar el programador contable para probar el piloto en pausa.
   - Para el piloto bancario pausado con 0225 y el receptor ya publicado, desplegar primero `librepaq-sync`. En ausencia de la clave del programador general, `librepaq-bank-pulse` sólo se habilita con un alta explícita del propietario en `lp_bank_pulse`. Verificar empresa, pausa, conciliación, fecha inicial y receptor. Registrar una sola organización, la huella SHA-256 binaria del enlace calculada dentro de PostgreSQL y la del endpoint exacto de origen verificado por separado. Nunca exportar la credencial ni copiarla desde los comandos de otras tareas.
   - Cada cinco minutos se autoriza una sola consulta y hasta cuatro documentos de esa empresa. El permiso vence en 60 segundos. Aun si el aviso se repite, el trabajo sólo puede consumirse una vez. No admite parámetros para elegir empresa, documentos ni asientos. Una nueva vinculación requiere nueva alta. Para detener el pulso retirar el alta de esa organización. La suspensión técnica detiene las entregas.
   - Validar dos ciclos con contacto reciente en ambos lados, cantidades coincidentes, acuses bancarios y cola contable intacta. Un resultado exitoso de pg_cron sólo acredita la ejecución de SQL.
5. En LibrePaq, el propietario o socio selecciona la empresa piloto, comprueba su RFC y pulsa **Configuración y Empresa → Integraciones → Activar LibreCarga**. En **Integraciones → LibreCarga** (`/integraciones/librecarga`) genera un código de un solo uso. En **Contabilidad → LibrePaq** (`/contabilidad/librepaq`) el administrador de la organización activa introduce el código en diez minutos y selecciona la fecha de corte. El RFC fiscal debe coincidir. Un contador puede consultar y reprocesar movimientos.
6. Configurar en LibrePaq las cuentas afectables y segmentos de la empresa. Verificarlos en la sección Equivalencias de LibreCarga. Preparar los históricos mientras el vínculo está pausado. En Movimientos, abrir las referencias para ver fecha, moneda, importe, aplicaciones, expediente y saldo previo. Los cambios operativos durante la pausa siguen alimentando la cola.
7. Activar únicamente la empresa piloto. **Sincronizar ahora** procesa el intercambio contable de la empresa activa. El programador también reintenta las entregas bancarias, incluso en pausa contable. Esperar la recepción y revisar las propuestas en LibrePaq. Verificar que el diario siga intacto antes de aprobar. Contrastar primero los saldos al corte con la Bóveda, auxiliares, saldos iniciales y pólizas existentes. Registrar únicamente el faltante verificado. Una apertura sin faltante se coteja sin generar asiento.
8. Verificar una operación por moneda y modalidad, los saldos al centavo y el primer cierre mensual antes de incorporar otra empresa. El cierre definitivo se efectúa en LibrePaq.

## Supervisión en ambos ERP

En **Super Admin → Integraciones** de LibreCarga (`/admin/integraciones`) se busca por organización o RFC sin cambiar la organización activa. En LibrePaq se usa **Administración → Integraciones** (`/admin?tab=integrations`). El panel técnico se reserva al superadmin. El cliente conserva la vinculación, corte, históricos, equivalencias, decisiones contables y desvinculación. Se requieren cuentas operativas separadas aun si una persona tiene ambos cargos.

| Necesidad | Procedimiento |
| --- | --- |
| Comprobar comunicación | En LibreCarga abrir el detalle y ejecutar el diagnóstico. Consulta el estado de LibrePaq y puede actualizar el catálogo bancario enmascarado del piloto. En LibrePaq el diagnóstico usa el último contacto recibido. |
| Detener envíos | En LibreCarga elegir **Suspender envíos**, escribir el motivo y confirmar. La cola sigue capturando cambios. |
| Detener recepción | En LibrePaq elegir **Suspender recepción** y confirmar con motivo. El contador puede decidir propuestas recibidas. |
| Recuperar | Cada plataforma levanta exclusivamente su suspensión. Respetar la pausa del cliente y verificar el siguiente ciclo antes de considerar recuperada la comunicación. |
| Reintentar | En LibreCarga usar **Reintentar fallos técnicos**. Se reencolan hasta 20 fallos de transporte vigentes con la misma identidad. El reintento no aprueba propuestas. Los rechazos y bloqueos contables los resuelve el cliente. |
| Investigar alertas | Revisar el RFC, el último contacto y los fallos de entrega. LibreCarga avisa tras más de 15 minutos sin contacto en una conexión activa o en pausa con el piloto bancario habilitado, salvo suspensión técnica. La resolución se conserva en el expediente. No se envían correos. |

Antes de restaurar el programador, cotejar el destino y las versiones bancarias pendientes por empresa. La tarea autenticada devuelve `bankStatements` para las versiones de estados y `bankCatalog` para las publicaciones del catálogo. Cada uno cuenta los intentos confirmados (`accepted`) y fallidos (`failed`) de esa ejecución. Cero intentos puede indicar que aún hay reintentos en espera. El HTTP 200 y el último contacto por sí solos no acreditan entrega bancaria. Verificar en destino el catálogo y el acuse de cada versión pendiente.

La función `librepaq-sync` reserva `adminList`, `adminDetail`, `adminDiagnose`, `adminSuspend`, `adminResume` y `adminRetry` a la plataforma. Las acciones técnicas usan organización, revisión, motivo e identificador único de solicitud. Evitar datos fiscales o personales en los motivos. Los clientes conservan las operaciones por organización activa.

El proceso de cinco minutos intercambia `POST /v1/status` con la credencial del vínculo incluso durante pausas. Comunica organización, pausa del cliente, suspensión del emisor, conteos de cola y fallos y fecha del último éxito. Recibe suspensión del receptor y conteos de propuestas pendientes, bloqueadas y rechazadas. Una suspensión conserva la credencial y el presupuesto de reintentos. Una revocación confirmada requiere que el cliente vuelva a vincular.

## Empresas independientes y desactivación

Las empresas que trabajan únicamente en LibrePaq no necesitan configurar nada. El acceso a LibreCarga está oculto en el menú principal y en la búsqueda de comandos. Sólo el propietario o socio autorizado dispone de la opción de activación en Configuración.

Para detener temporalmente los envíos, usar **Pausar** en LibreCarga. Para retirar el acceso, elegir la empresa en LibrePaq y pulsar **Configuración y Empresa → Integraciones → Desactivar LibreCarga → Desactivar y desvincular**. Los códigos y la conexión dejan de funcionar de inmediato. Se conservan las pólizas, los documentos y las equivalencias. En el siguiente intento de sincronización, LibreCarga retira la credencial revocada. El ciclo de estado también comprueba conexiones pausadas. Para reconectar se requiere activar el módulo y generar un código nuevo.

## Facturas de gasto de proveedores extranjeros

1. En LibreCarga confirma que el proveedor figure como **Extranjero**. Captura folio, fecha, moneda, importe, tipo de cambio y embarque. En los documentos de la factura adjunta el PDF original (hasta 10 MiB) y completa la aprobación de la compra. La moneda por sí sola no identifica un proveedor extranjero.
2. Con la vinculación activa, espera la sincronización o pulsa **Sincronizar ahora** en **Contabilidad → LibrePaq**. Si la compra quedó en revisión por falta de PDF, vincula el documento correcto a la factura. El cambio genera una nueva versión. También puedes pulsar **Reprocesar** en Movimientos.
3. En LibrePaq abre **Integraciones → LibreCarga → Bandeja**. En el detalle pulsa **Descargar PDF original**. Compara el folio y el importe con el respaldo. Selecciona **Proveedor extranjero del catálogo** con país e identificación fiscal, revisa las equivalencias, la distribución y las partidas antes de aprobar.
4. Tras aprobar, busca el folio en la **Bóveda Digital** y abre el detalle del comprobante para descargar la misma copia. El identificador interno empieza por `EXT-LC-`. La factura extranjera no requiere XML ni UUID del SAT. El PDF queda en almacenamiento privado de LibrePaq, independiente del archivo en LibreCarga.

En el ejemplo del laboratorio, 2,000 USD a 18.50 generan un cargo de 37,000 MXN a costo de flete y un abono de 37,000 MXN a proveedores. La aprobación de la factura deja el banco intacto. El registro del pago corresponde a un movimiento separado.

Si al reintentar aparece `LC_PDF_ORIGINAL_CHANGED`, verifica si la factura ya tiene una versión posterior con su nuevo adjunto. El envío anterior conserva su huella para impedir que un reemplazo suplante al original. No dupliques la captura.

## Criterios contables implementados

- Para PPD, separar banco, cartera y reclasificación fiscal. Para PUE usar la cuenta de enlace configurada. Un REP tardío reclasifica impuestos sin repetir el efectivo. Para un REP recibido, importar primero su XML en la Bóveda de LibrePaq si falta y seleccionar el comprobante relacionado al revisar la propuesta.
- Si la cancelación de un REP reabre la factura y el extracto importado conserva el depósito, revisar los reversos y la línea bancaria sin aplicar. La cuenta de cobros por identificar es de pasivo y la de pagos por identificar, de activo. Usar como fecha de la reclasificación la fecha de desvinculación. Cotejar antes y después los saldos de banco y cartera.
- Para USD o EUR conservar los importes originales y el tipo documental. Cuando falta la paridad, la fuente consulta el histórico de la fecha fiscal. La ausencia de una paridad válida genera revisión. El catálogo bancario nativo de LibrePaq permite MXN y USD. Para EUR se usa una cuenta MXN configurada expresamente, con importe auxiliar, moneda y tipo de cambio de la partida.
- Los segmentos se resuelven por embarque y modalidad. Las distribuciones usan centavos y control de remanentes. Las notas de crédito siguen el linaje disponible. Los conceptos explícitos `CUS-DTA`, `CUS-IGI` y `CUS-IVA` se llevan a cuentas de terceros. Las demoras requieren autorización. La prima ligada a una factura vigente se excluye del gasto independiente.
- El contador revisa las provisiones de ingreso y costo con el soporte de cada concepto y elige un periodo abierto. El documento definitivo vuelve a evaluar el devengo y, si corresponde, origina su reversión. Una corrección posterior se relaciona con la póliza previa. Para un periodo cerrado se requiere decidir en un periodo abierto.
- Para el tablero las cuentas por cobrar, las cuentas por pagar y bancos son acumulados al final del día solicitado. La actividad mensual de ingresos y costos es documental, neta de notas y bajas aplicables. Las provisiones, comisiones y primas independientes siguen en su propia revisión y en la rentabilidad por embarque. Los movimientos externos al puente en cuentas comparadas pueden explicar diferencias.

## Conciliación y recuperación

| Síntoma | Actuación |
| --- | --- |
| Diferencia de saldo | Pulsar el nombre de la métrica en Conciliación, revisar cuenta, póliza, UUID, expediente y origen. Consultar también los pendientes de cierre y los movimientos locales sin acuse. N/D requiere comprobar el dato faltante. |
| XML faltante, ajeno o discrepante | Verificar el respaldo privado y su identidad fiscal. Corregir en origen o en la Bóveda y reprocesar. El lector de origen comprueba CFDI 4.0 y admite como máximo 5 MiB. |
| Saldo documental anterior al corte | Comparar el importe abierto con el auxiliar y los comprobantes ya contabilizados. El saldo agregado de la cuenta por sí solo no acredita el faltante de un documento individual. Se exige verificación del contador. |
| REP agrupado de proveedor | Confirmar los UUID e importes de todas las aplicaciones de la misma transferencia. Un REP completo resuelve el lote al aprobar. Si un pago cambia después, revisar el REP en Bóveda antes de ajustar la reclasificación. |
| Cierre sin desembolso | Verificar la autorización de CxP y configurar `role:adjustment` con una contrapartida distinta de bancos y caja. |
| Redondeo de parcialidades | Para el centavo residual configurar `role:rounding` con una cuenta de resultados en MXN distinta de cartera, banco y diferencial cambiario. |
| Baja de CFDI | Verificar la confirmación fiscal y la fecha. Si el periodo está cerrado, elegir una fecha posterior en periodo abierto. Nunca usar la fecha de borrado como prueba fiscal. |
| Pérdida de respuesta o interrupción | Reintentar preservando el UUID y la instantánea. Cada 20 segundos se intenta iniciar una tanda de hasta 20 eventos por empresa con reserva de tres minutos. Las tres tandas permiten hasta 60 avisos por minuto y dejan margen para las consultas de documentos y estado. Si el ciclo anterior sigue activo, el candado evita que se solapen. Las entregas se hacen en grupos de cinco. El reintento automático se difiere con un máximo de una hora y se detiene al octavo intento o ante un error permanente. |
| Propuesta bloqueada o rechazada | Corregir el dato, la equivalencia o el soporte y usar **Reprocesar**. La nueva versión deja trazabilidad. Una versión tardía carece de prioridad sobre la última. |
| Necesidad de parar envíos | Pausar la empresa en Configuración. Revisar los envíos ya en curso y consultar Historial. Tras corregir, reanudar y verificar el cursor de acuses y las referencias recuperadas. |
| Rotación del vínculo | Revocar desde la empresa correspondiente y terminar la desvinculación en LibreCarga. Generar un código nuevo para el mismo par, RFC y corte. Si se cambió el RFC, el corte o la empresa, revisar el historial y planificar una transición explícita. |
| Retirada de la versión | Pausar las conexiones, conservar cola, comprobantes y acuses. Volver al código aprobado y revisar las propuestas pendientes. Cualquier póliza ya aprobada requiere un ajuste o reversión con el contador. Conservar las tablas y sus evidencias. |

La recuperación de acuses usa hasta cinco páginas de 250 cambios por ciclo y guarda el cursor en la misma transacción que el cambio de estado. La revocación invalida la credencial de servicio. Las acciones normales de soporte nunca necesitan revelar esa credencial.
