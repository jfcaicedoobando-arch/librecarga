# Históricos mensuales y revisión documental

## Alcance de las pantallas

En LibreCarga, el cliente abre Contabilidad → LibrePaq y elige **Mes para revisar**. **Consultar mes** calcula un inventario sobre las fuentes operativas. No envía adjuntos, prepara movimientos ni consulta el SAT. El estado sin incidencias sólo se refiere a las verificaciones locales disponibles. Hay dos clasificaciones independientes.

- Sin incidencias, por revisar o baja describen el origen.
- Nuevo, en cola o sin cambios describen el estado de la entrega.

Con el enlace en pausa, el administrador puede preparar el mes sin modificar la fecha de corte. La selección incluye los pendientes recuperados al revincular. La conexión sigue pausada. Al activarla, únicamente se toman versiones seleccionadas del mes. Las creaciones posteriores quedan diferidas hasta preparar otra vez. El panel identifica el lote activo y permite consultar la cola completa. Antes de liberar todos los meses hay una segunda confirmación explícita. Revisar el corte y los saldos abiertos previamente.

LibrePaq muestra **Integraciones → LibreCarga → Histórico** al contador de la empresa habilitada. El informe usa la última versión recibida por origen y los CFDI en Bóveda del ejercicio. El filtro mensual del informe es documental. La fecha de un REP puede diferir del mes del cobro que determina el lote. Una referencia por folio es una pista que requiere confirmar el XML y el UUID en el origen. Las bajas de la papelera no acreditan una cancelación fiscal. Examinar los avisos de UUID compartido antes de revisar una reversión. Las filas se cuentan por origen o documento de Bóveda no vinculado. Una misma identidad fiscal puede aparecer en más de una fila.

El proveedor extranjero que presenta un UUID requiere cotejo de XML, al igual que una nota de crédito con UUID. Para gastos extranjeros sin CFDI continúa la ruta de PDF privado. Ante una instantánea anterior con ambos tipos de soporte, recuperar el acuse o preparar una nueva versión.

## Validación sin datos de clientes

Usar dos worktrees hermanos llamados LibreCarga y LibrePaq. Seguir [el laboratorio de Docker](../../scripts/puente/README.md) con el proceso de loopback y los servicios exclusivamente en la red interna. Ejecutar en orden sobre un laboratorio nuevo.

```sh
node scripts/puente/local-evidence.mjs --run --direct
node scripts/puente/browser/run.mjs --run
node scripts/puente/browser/cutoffs.mjs
node scripts/puente/browser/history.mjs --built
```

La última prueba requiere que el escenario de navegador anterior haya preparado la empresa A. Examina los contadores y las versiones de las filas antes y después de consultar las dos aplicaciones. Ejecutar sin escrituras concurrentes. Las suites SQL de las migraciones de históricos se incluyen automáticamente en la instalación limpia y en la actualización.

## Validación privada con una proyección del ejercicio 2026

Las comprobaciones siguientes son locales y opcionales. No subir entradas, originales ni resultados por documento a Git ni a CI. Usar una copia desechable del laboratorio. El exportador privado debe anonimizar de forma consistente las identidades de ambas fuentes antes de enviar cualquier dato a los contenedores.

```sh
node scripts/puente/local-year-ledger.mjs < proyeccion.json
node scripts/puente/local-history-audit.mjs < proyeccion.json
node scripts/puente/local-history-http.mjs < proyeccion.json
node scripts/puente/browser/history.mjs --sample
```

En PowerShell se puede usar `Get-Content -Raw -LiteralPath $archivo | node scripts/puente/local-history-audit.mjs` para suministrar la entrada. Los tres primeros comandos leen JSON de stdin. Los dos primeros revierten sus transacciones. La prueba HTTP crea una pareja de empresas de prueba, revoca el vínculo de diciembre, prepara las ventas y reconecta al corte de enero. Deja la conexión en pausa. El último comando abre Chromium sobre esta pareja y comprueba que ambas pantallas leen la muestra sin modificar los datos. Descartar los contenedores después de la prueba privada.

- `docs`, `journals`, `lines` siguen [el formato del diario enmascarado](idempotencia-2026.md). Las referencias `ref` son 18 dígitos hexadecimales sustitutos del folio normalizado. `extra` recoge documentos posteriores sin póliza, con el mismo formato de `docs`.
- `items` contiene las filas operativas. Para cada fila se usan `id`, `kind`, `d`, `cur`, `a` y `state`. Los documentos añaden `u`, `ref`, `foreign_doc`, `issue`, `blocked_tc`, `expected` y el UUID opcional `candidate`. Las bajas indican `confirmed` y `trash`. Los identificadores y UUID son sustitutos aleatorios. Los campos `expected` y `candidate` son controles de la auditoría independiente y nunca se proporcionan al motor de enlace.
- En la prueba de volumen se sustituye temporalmente la entrada de la vista de fuentes de LibreCarga dentro de una transacción. Las funciones de selección, preparación, toma de la cola y recepción son las instaladas. Se conservan fechas, monedas e importes. Para extractos y aperturas sin desglose de signo se usa una entrada sintética. Para la coincidencia documental se usa una contraparte de prueba, un XML de prueba y la paridad de Bóveda cuando coincide la moneda. Faltan los originales y los vínculos operativos completos. Los diagnósticos de archivos y la clasificación resultante sólo describen esa reconstrucción.
- La prueba HTTP elige una venta por mes ya contabilizada en el respaldo, carga facturas nativas y coteja una propuesta por entrega mensual. Usa XML generados, contrapartes ficticias, sin impuestos de prueba sobre el total observado, un tipo de cambio diario simulado al valor documental y asientos de control simplificados. Confirma que un cliente sin mes explícito no reanuda un lote mensual. El informe devuelve un candidato para una venta sin UUID o el vínculo original para una concordante. Ninguna de esas acciones altera el diario.

La conservación del diario y la ausencia de duplicados no certifican los impuestos, la clasificación de cuentas, la conciliación bancaria ni la cobertura de documentos posteriores al corte.
