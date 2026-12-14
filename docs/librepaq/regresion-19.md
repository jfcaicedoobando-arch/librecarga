# LibreCarga y LibrePaq · Regresión de los 19 hallazgos

La ronda cubre nueve P1 financieros y diez hallazgos de operación, cierre e interfaz. Se usaron empresas sintéticas y dos instalaciones locales de PostgreSQL 17. Las pruebas combinan operaciones por HTTP, aprobaciones reales en PostgreSQL con datos de prueba, comprobaciones del motor y navegación con Chromium. Las propuestas sólo afectan al diario después de la aprobación del contador.

## Evidencia del 13 de diciembre de 2026

Los dos árboles de trabajo usan las bases `419427c55fd1` de LibreCarga y `9fbf7b1ba225` de LibrePaq. Son las referencias de partida. La validación incluye los cambios locales del puente.

| Comprobación | Resultado | Registro |
|---|---|---|
| Actualización y reconstrucción independiente | 31 de 31 etapas. Coinciden las huellas de 500 archivos de LibreCarga y 76 de LibrePaq. | [Laboratorio](regresion-19-laboratorio.json) |
| Recorridos de navegador | Vinculación, dos gastos extranjeros, aislamiento y conciliación aprobados. Cada PDF recuperado coincide con el original. | [Navegador](regresion-19-navegador.json) |
| Correcciones | Los ocho grupos de regresión cubren 19 identificadores distintos. | [Resultados por hallazgo](regresion-19-hallazgos.json) |

La [consulta de diario](verificar-diario-demo.sql) confirmó 13 pólizas de la empresa A con responsable de aprobación. Cargos y abonos sumaron $42,423.66 cada uno. Ninguna propuesta pendiente, bloqueada, rechazada o sustituida originó un asiento. La empresa independiente conservó sus dos pólizas de prueba y el módulo desactivado.

Los dos ERP coincidieron en las 40 comparaciones en pesos de noviembre de 2026. El [recorrido de cortes](../../scripts/puente/browser/cutoffs.mjs) también contrasta cada cifra con los importes de las operaciones de prueba.

| Día | CxC | CxP | Bancos | Ingresos | Costos |
|---|---:|---:|---:|---:|---:|
| 10 | 116.00 | 0.00 | 0.00 | 100.00 | 0.00 |
| 11, 13 y 15 | 58.00 | 0.00 | 58.00 | 100.00 | 0.00 |
| 16 | 116.00 | 0.00 | 58.00 | 100.00 | 0.00 |
| 22 | 116.00 | 37,000.00 | 58.00 | 100.00 | 37,000.00 |
| 23 y 30 | 116.00 | 41,567.66 | 58.00 | 100.00 | 41,567.66 |

## Comprobaciones de código

| Alcance | Aprobadas |
|---|---:|
| LibreCarga, integración, liquidaciones e historial de migraciones | 317 de 317 |
| LibreCarga, selección de cobranza, tesorería, CxP y accesos en 64 archivos | 405 de 405 |
| LibrePaq, suite local en 243 archivos | 1,477 de 1,477 |
| Funciones Edge de ambos sistemas con Deno | 21 de 21 |
| Ejecutor local de evidencia con Node | 4 de 4 |

También pasaron la verificación de tipos de ambos ERP, la compilación de las aplicaciones para el laboratorio, la comprobación de tipos de las dos funciones Edge y ESLint del código revisado de LibreCarga. El alcance de Vitest en LibreCarga fue dirigido. Se usaron los [filtros financieros y de permisos de la ronda anterior](regresion-11.md), agregando la prueba de liquidaciones y los nuevos casos del historial.

## Qué debe revisar el contador

1. En **LibrePaq → Integraciones → LibreCarga → Configuración**, asignar las cuentas de enlace de contado. Si antes se usó una cuenta de bancos o caja como enlace PUE, elegir una cuenta transitoria distinta. La actualización conserva el catálogo existente. Los conflictos impiden aprobar.
2. Para liquidar comisiones por transferencia, capturar la referencia exacta del estado de cuenta y la fecha del pago. Importar el cargo en MXN en LibreCarga. Se exige una única coincidencia pendiente de la misma empresa, fecha, referencia e importe y sin otra aplicación. Si falta o es ambigua, revisar el cargo y reprocesar la liquidación en **Movimientos**. No se elige automáticamente entre dos cuentas candidatas.
3. En la bandeja de LibrePaq, aprobar primero el cargo contra **Pagos por identificar** y después la liquidación contra **Comisiones por pagar**. El cargo es la única salida de banco. Los pagos en efectivo mantienen el flujo de caja.
4. Consultar **Conciliación** después de sincronizar. Al corregir un rechazo, la decisión original queda en el historial. En caso de falla del auxiliar se puede reintentar sin cambiar el corte.

Las bajas históricas sin fecha acreditada requieren revisión. No se asigna una fecha artificial ni se modifican directamente pólizas anteriores. Para corregir operaciones ya aprobadas se requiere una nueva revisión y, cuando procede, una reversión en período abierto.

## Matriz de aceptación

Los nombres en la última columna corresponden a archivos de [regresion19](../../scripts/puente/regresion19). Las pruebas SQL de LibrePaq se ejecutan desde su carpeta `supabase/tests`.

| ID | Resultado exigido | Prueba |
|---|---|---|
| FIN-01 | Bloquear el primer XML si PUE y PPD discrepan. Dos ventas PPD dejan $232 en cartera y $0 en banco. | ventas/fiscales |
| FIN-02 | Impedir que el enlace PUE use banco o caja. Un solo cobro y enlace en cero. | ventas/fiscales, interfaz |
| FIN-03 | Conservar el depósito del 11 de noviembre y reclasificar el 16. Banco de $58 en los cortes del 11, 15, 16 y 30. | fechas/fechas, browser/cutoffs |
| FIN-04 | Impedir el REP anterior al pago y el devengo del 24 registrado el 2. Una previsualización deja cero pólizas. | librecarga-fechas-efectivas.sql, recorrido, fecha-interfaz |
| FIN-05 | Dar de baja el anticipo a su paridad original. Cerrar USD y MXN en cero aunque se apliquen USD 50.01 y 49.99, en distinto orden o a dos facturas. | compras/valuacion |
| FIN-06 | La eliminación de un pago de USD 100 en diciembre conserva noviembre. Los dos ERP coinciden en $39,717.66 y $41,567.66 para los cortes respectivos con las dos compras del navegador. | fechas/fechas |
| FIN-07 | Conservar los costos y las cuentas por pagar de noviembre al cancelar en diciembre notas nacionales o extranjeras. La nacional espera confirmación fiscal. | fechas/fechas |
| FIN-08 | Admitir pagos USD con paridad distinta a la factura y contabilizar la diferencia sin alterar el banco. | compras/valuacion |
| FIN-09 | Repartir lotes de dos y cuatro facturas al centavo, cruzar monedas y aprobar el REP sin utilidad ficticia. | compras/valuacion |
| LOG-01 | El DTA por cuenta del cliente forma parte de CxC. Ingresos propios de $100 o $133.33 y CxC de $216. | ventas/terceros |
| LOG-02 | Exigir el UUID sustituido en la relación 04 aun cuando el XML exista en Bóveda. Bloquear relación 01 o ausente. | ventas/sustitucion |
| TES-01 | Preservar la moneda real de la cuenta en ambos sentidos USD y MXN y rechazar evidencia bancaria inconsistente. | compras/valuacion |
| COM-01 | Verificar el cargo de vendedor por $300 y de broker por $500, impedir reutilización y conservar el pago de caja por $200. | comisiones |
| CIE-01 | Mantener el rechazo en el historial y retirarlo del cierre tras corregirlo. Dos aprobaciones simultáneas generan la misma póliza. | recorrido |
| UI-01 | Distinguir alta del REP, baja, póliza previa y reversión registrada en ambos sistemas. | interfaz |
| UI-02 | Si desaparece la fila 26, cerrar el detalle obsoleto y recuperar las 25 propuestas de la primera página. | interfaz |
| UI-03 | Recuperar el auxiliar de costos con Actualizar saldos y con Reintentar auxiliar, manteniendo corte y página. | interfaz |
| UI-04 | Al consultar equivalencias y volver, conservar fecha y motivo de la propuesta. Cerrar descarta la edición. | interfaz |
| UI-05 | Abrir con teclado, ver Cerrar detalle y recuperar el foco en la fila de origen en 390 y 1440 píxeles. | interfaz |

## Cómo repetir la validación

Usar los dos árboles hermanos, con las dependencias instaladas, Docker local y el servicio de loopback del [laboratorio](../../scripts/puente/README.md). El primer comando requiere un entorno nuevo y un directorio de salida inexistente. El laboratorio rechaza servicios ajenos. No ejecutar contra servicios de la nube.

```powershell
node scripts/puente/local-evidence.mjs --run --direct --out ./evidencia-19
node scripts/puente/browser/run.mjs --run
node scripts/puente/browser/cutoffs.mjs
node scripts/puente/regresion19/run.mjs
```

La primera ejecución compara la actualización sobre los catálogos anteriores con una instalación directa en otras dos bases. Las migraciones nuevas de esta ronda son LibreCarga 0165 a 0170 y LibrePaq 20261227000015, 20261227000017, 20261227000018 y 20261227000019. Se conservan las correcciones de compatibilidad del historial previo descritas en el laboratorio.

La prueba de interfaz simula la desaparición concurrente de una fila y dos fallos HTTP 503 del auxiliar. La de comisiones reproduce el adaptador de lectura de la cartola con datos devueltos por PostgreSQL. La base de cada ERP valida las liquidaciones y los asientos en transacciones con reversión. El recorrido de acuses utiliza ambos servicios HTTP y deja su empresa sintética en pausa. El disparo programado se simula con el cron local desactivado. SAT, PAC, correo y notificaciones externas quedan fuera del entorno.

Para activar en la nube se requiere la autorización independiente y el [procedimiento de operación](README.md).
