# Integridad de la integración contable · A01–A17

13 de diciembre de 2026 · Laboratorio local · Cambios pendientes de revisión

La validación cubre nueve hallazgos P1 y ocho P2. El [ejecutor](../../scripts/puente/regresion17/run.mjs) verifica los identificadores de las migraciones por su SHA-256, la red interna y los cron desactivados. Ejecuta los casos de datos en transacciones revertidas y reserva una empresa sintética independiente para el flujo por HTTP y navegador.

## Criterios verificados

| Caso | Resultado esperado | Regresión |
|---|---|---|
| A01 · P1 | El diario rechaza la baja y la inversa manual. Dos sincronizaciones y la repetición de la aprobación conservan la póliza vigente. Las correcciones de origen pueden revertirla. | diario, inversa, http, traspasos |
| A02 · P1 | Editar el concepto conserva el embarque, dos vínculos de divisa y $41,567.66 de costo total. Repetir la edición crea una sola bitácora. Se rechazan ediciones vencidas, de otra empresa o con el periodo cerrado. | diario, concepto |
| A03 · P1 | Factura extranjera y aplicación usan el mismo auxiliar. El saldo individual es cero y se rechaza aplicar a una cuenta distinta de la acreditada. | extranjero |
| A04 · P1 | El borrador de $500 no satisface la apertura. Se contabilizan dos partidas y permanece el saldo cuando se retira el borrador. Las pruebas de la empresa independiente conservan su comportamiento nativo. | borrador |
| A05 · P1 | Cambiar el saldo inicial de $0 a $1,850 o sustituir el auxiliar invalida el cotejo. La propuesta sigue pendiente y no duplica el saldo. | apertura |
| A06 · P1 | La apertura de USD 100 conserva los $1,850 y su moneda. Al aplicar, ambos saldos quedan en cero. | apertura |
| A07 · P1 | Un cargo aplicado de $300 o $500 no se puede retirar sin resolver la comisión. Se conserva una sola salida y el tránsito queda en cero. | comisiones |
| A08 · P1 | Se rechaza el anticipo anterior a la fecha de saldo inicial. En el primer día válido el banco queda en $48 en ambos sistemas. | anticipos |
| A09 · P1 | Las bajas de anticipos y traspasos incluyen su fecha efectiva. El mes de origen conserva su saldo. La RPC rechaza retroceder la reversión del traspaso. | bajas, traspasos |
| A10 · P2 | Si la compra extranjera sin XML tiene subtotal y total distintos, se bloquea para revisión antes de generar la póliza. En el caso de prueba se evita cargar $296 adicionales al costo. | extranjero |
| A11 · P2 | El gasto asignado a una cuenta 601 del expediente coincide en rentabilidad y conciliación, ambos en $43,417.66. | extranjero |
| A12 · P2 | El anticipo de $10 solamente acepta la devolución exacta. Se rechazan $9.98, $9.99 y $10.01. | anticipos |
| A13 · P2 | La venta PUE en tránsito deja CxC de $232 el día 10 y $58 al cobrar el día 11 en ambos ERP. Se comprueba una sola entrada de $116 y tránsito cero. | pue |
| A14 · P2 | El documento de $108 conserva $50 de ingreso, $50 de DTA y $8 de impuesto. Se prueban también importes pequeños y un documento sin impuestos. | dta |
| A15 · P2 | El crédito de USD 5 entre embarques de pesos distintos omite la porción nula y conserva las sumas en USD y MXN. También se prueban USD 0.01, 0.02 y 10. | desglose |
| A16 · P2 | Retirar la condición de cuenta afectable no oculta los $41,567.66 de cuentas por pagar ya contabilizados. | diario |
| A17 · P2 | El formulario conserva el corte al revincular. Una fecha incompatible da HTTP 409 sin consumir el código. La fecha original recupera la conexión en pausa. | http y LibrePaq.test.tsx |

## Cómo operar los casos de excepción

- En **Pólizas**, usar **Editar concepto** para corregir exclusivamente la descripción de una póliza de LibreCarga. Corregir importes, cancelaciones y asignaciones desde el origen. Revisar la nueva propuesta antes de aprobarla.
- Una apertura que cambió desde la vista previa requiere rechazar la versión vencida, reprocesar la fuente y cotejar el auxiliar actualizado. No se resta automáticamente el saldo de otros documentos.
- Ante un conflicto en el auxiliar del proveedor, cotejar la cuenta usada al aprobar la factura y corregir la equivalencia del tercero. Una comisión pendiente de resolución conserva el cargo bancario original.
- La integración no decide el tratamiento de impuestos extranjeros cuando la fuente solo acredita el total. El contador debe revisar ese desglose. Las compras extranjeras respaldadas con PDF y sin diferencias de base siguen el flujo habitual.

## Reproducción

Se usaron dos árboles hermanos de trabajo con los cambios locales sobre las bases `419427c55fd1` de LibreCarga y `9fbf7b1ba225` de LibrePaq. Se aplicaron en local [0171 entonces, ahora 0172](../../drizzle/migrations/0172_librepaq_integridad_contable.sql) de LibreCarga y las migraciones 20261227000020 y 20261227000021 de LibrePaq. Se verificó la actualización sobre el laboratorio existente y se reconstruyeron dos bases PostgreSQL 17 vacías con 501 y 78 migraciones.

Desde LibreCarga, con la [demo aislada](../../scripts/puente/README.md) preparada, los clientes locales recompilados y el recorrido de navegador ya completado, ejecutar en serie los comandos siguientes. Los casos de bajas requieren una fecha de negocio posterior al 30 de noviembre de 2026.

```powershell
node scripts/puente/local-sql.mjs
node scripts/puente/browser/cutoffs.mjs
node scripts/puente/regresion17/run.mjs
node scripts/puente/local-replay-direct.mjs --run
```

El resultado por caso y los archivos de detalle se guardan en `test-results/puente-regresion17/`. El último comando prepara bases desechables adicionales y verifica las diez pruebas SQL desde cero. La suite de 17 incluye otros 28 importes de pago contra facturas en USD. Se usan datos sintéticos, XML de prueba y metadatos de almacenamiento en las variantes de cálculo. El control independiente de Bóveda descarga el PDF privado de la demo, comprueba su huella y prueba los reintentos concurrentes.

## Controles complementarios

Pasaron 721 pruebas seleccionadas de LibreCarga, incluidas 306 comprobaciones del historial de migraciones, 1,477 pruebas locales de LibrePaq y 21 pruebas de Edge. Los dos clientes compilaron y pasaron TypeScript. Se ejecutaron ESLint sobre los archivos revisados de LibreCarga y Deno lint sobre el cliente Edge. También se comprobaron ocho fechas de conciliación, 40 saldos, el funcionamiento independiente de LibrePaq y los recorridos anteriores de ventas, compras, REP, comisiones y tesorería.

El ejecutor de LibrePaq omitió la comprobación nativa XSD de Anexo 24 por falta de `xmllint`. Esta evidencia es local. La simulación de seis meses, el CI de GitHub y la publicación quedan fuera de esta corrección.
