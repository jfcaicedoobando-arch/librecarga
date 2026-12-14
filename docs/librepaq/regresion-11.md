# Reauditoría contable de LibreCarga y LibrePaq

13 de diciembre de 2026 · Pruebas locales con empresas y comprobantes sintéticos

Se revisaron las ramas locales `codex/puente-contable` sobre LibreCarga `419427c55fd1` y LibrePaq `9fbf7b1ba225`. Esas referencias coincidieron con `main` al consultar GitHub. Identifican la base anterior a los cambios locales. No se aplicaron migraciones ni se publicaron versiones en la nube.

## Resultados de la nueva ejecución

| Comprobación | Resultado |
| --- | --- |
| [Instalación, operación y recuperación](resultado-regresion.json) | 31 de 31 etapas aprobadas. Los historiales actualizados y los instalados desde cero coinciden por SHA-256. |
| LibreCarga | De 485 a 494 archivos de migración. Las nueve copias de Drizzle en el historial de CI coinciden con sus originales. |
| LibrePaq | De 58 a 72 migraciones. Incluye la validación adicional del reenvío tras una cancelación. |
| Contrato y SQL | Contratos iguales por SHA-256, tres suites SQL en LibreCarga y seis en LibrePaq, todas con reversión de los datos de prueba. |
| Pruebas de código | 1,458 en LibrePaq, 706 seleccionadas en LibreCarga (301 + 405), 20 de Deno entre las dos funciones y 4 del ejecutor de evidencias. |
| Compilación | TypeScript y compilaciones locales de los dos ERP aprobados. ESLint en el módulo contable y los scripts del laboratorio sin advertencias. Vite advirtió sobre tamaño de paquetes e importaciones dinámicas. |

## Conciliación al centavo

Pasaron los [cinco recorridos de Chromium](resultado-navegador-regresion.json). Las dos compras sin XML de USD 123.45 agregaron una póliza cada una, por $2,283.83 MXN, previa aprobación y comprobación del PDF original. La empresa sin integración mantuvo su diario y no hizo consultas del puente al abrir la vista. Al cambiar de empresa no se mostraron propuestas ajenas.

En los [ocho cortes](../../scripts/puente/browser/cutoffs.mjs) los dos ERP coincidieron con el cálculo independiente de las operaciones de prueba. Las 40 diferencias fueron de $0.00 MXN. Se agrupan las fechas con saldos idénticos.

| Noviembre de 2026 | Cuentas por cobrar | Cuentas por pagar | Bancos | Ingresos | Costos |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 | 116.00 | 0.00 | 0.00 | 100.00 | 0.00 |
| 11, 13 y 15 | 58.00 | 0.00 | 58.00 | 100.00 | 0.00 |
| 16 | 116.00 | 0.00 | 58.00 | 100.00 | 0.00 |
| 22 | 116.00 | 37,000.00 | 58.00 | 100.00 | 37,000.00 |
| 23 y 30 | 116.00 | 41,567.66 | 58.00 | 100.00 | 41,567.66 |

El día 16 se anuló la aplicación del cobro. El depósito de $58 siguió en el banco, pendiente de conciliación. Se comprobó el auxiliar de costos en la pantalla de cierre.

La [consulta de control en LibrePaq](verificar-diario-demo.sql) encontró 13 pólizas de integración con aprobador registrado y tres compras extranjeras con tres pólizas distintas. No hubo pólizas descuadradas. Las 17 propuestas bloqueadas, una pendiente, una rechazada y diez sustituidas de la demo no generaron asientos. La empresa independiente conservó dos pólizas propias y la empresa desvinculada terminó sin pólizas.

## Primera oleada · Contabilización y Bóveda

| Caso | Comportamiento verificado | Regresión |
| --- | --- | --- |
| P1-01 | Una baja por $150 de la factura de $116, con otro RFC, otro origen o sin evidencia fiscal, queda bloqueada. Se vuelve a validar la Bóveda al aprobar. | [Dos ERP](../../scripts/puente/local-regression.mjs) y LibrePaq `librecarga-recepcion-segura.sql` |
| P1-02 | La factura del día 10 y la baja del 29 no permiten revertir el día 2. Un periodo cerrado obliga a escoger otro abierto que respete las fechas del documento, la póliza y la baja. | LibrePaq `librecarga-fechas.sql` y `librecarga-recepcion-segura.sql` |
| P1-03 | La reversión deja de ser un vínculo vigente. La cancelación fiscal confirmada desvincula el CFDI. Una reactivación contradictoria requiere revisión y el reintento de la baja no genera otra póliza. | [Cobro y REP](../../scripts/puente/local-collection.mjs) y [baja de factura](../../scripts/puente/local-regression.mjs) |
| P1-04 | Un UUID contabilizado no oculta una exclusión, un diagnóstico de origen o discrepancias de fecha, RFC o método de pago. | LibrePaq `librecarga-recepcion-segura.sql` |
| P1-05 | Cambiar el expediente conserva una sola ficha vigente por compra. USD 2,000 a 18.50 representan $37,000 MXN. El historial de archivos conserva las versiones anteriores al cambiar el PDF. | LibrePaq `librecarga-documento.sql` y [control del PDF](../../scripts/puente/local-foreign-integrity.mjs) |

## Segunda oleada · Bancos, pagos y trazabilidad

| Caso | Comportamiento verificado | Regresión |
| --- | --- | --- |
| P2-01 | Se reconocen las cuentas antes, el día y después del corte. El saldo compara lo ya contabilizado y propone sólo la diferencia comprobada. Se probaron cambios de signo, fechas, cero y reenvíos. | [Origen](../../supabase/tests/librepaq_apertura.sql) y LibrePaq `librecarga-apertura.sql` |
| P2-02 | Una transferencia de $116 puede cotejar un REP de $80 + $36 o comprobantes individuales. Repetir la entrega no duplica el movimiento. | [Lote](../../supabase/tests/librepaq_rep_lote.sql) y LibrePaq `librecarga-rep-lote.sql` |
| P2-03 | Una condonación autorizada conserva una referencia al soporte sin exponer el motivo privado. El asiento afecta la deuda y la contrapartida configurada, sin cargos a bancos. | [Ajustes MXN y USD](../../scripts/puente/local-adjustment.mjs) |
| P2-04 | En la baja del REP y su cobro se usa el 16 de noviembre, la fecha efectiva. El recorrido de revisión no fuerza la fecha. | [Origen](../../scripts/puente/local-regression.mjs) y LibrePaq `tests/librecarga-cobro-e2e.ts` |
| P2-05 | Los pagos de USD 50.01 y 1,949.99 extinguen USD 2,000 al centavo. Se respeta la salida bancaria y el residuo se separa de la diferencia cambiaria. | [Parcialidades](../../scripts/puente/local-rounding.mjs) |
| P2-06 | Al desactivar la conexión desde LibrePaq se registra la revocación remota sin atribuirla al último administrador de LibreCarga. La otra empresa permanece activa. | [Vinculación en Chromium](../../scripts/puente/browser/link.mjs) |

## Casos adicionales encontrados al volver a auditar

1. Al insertar un pago anterior cambiaba el centavo asignado a un pago ya enviado. La nueva versión vuelve a la cola para su revisión. Se probó con una aplicación retroactiva de USD 0.01.
2. La multiplicación binaria de USD 0.29 por 18.50 producía $5.36 en algunos cálculos. La conversión decimal da $5.37, como PostgreSQL. Se probó con una última parcialidad de USD 0.29.
3. Una baja de compra extranjera conservaba la ficha en los totales vigentes. Se excluye mediante la reversión aprobada, se conserva el PDF y la reactivación recupera la misma ficha. El estado del SAT no se modifica.
4. La baja de una aplicación de un REP agrupado podía pasar como vinculada. Ahora queda en revisión con el UUID. No se revierte por cuenta propia el lote completo.
5. Después de aprobar una cancelación correcta de $116 se aceptaba como coincidente otra versión por $150 porque el CFDI ya estaba desvinculado. Se reprodujo antes del cambio. La migración 14 exige el cotejo también tras la baja. Se verificaron cambios de importe, RFC, fecha, método, tercero, referencia y origen.

## Alcance operativo

- Se requieren las equivalencias aplicables a cada empresa. Para condonaciones se usa `role:adjustment`. Si hay un centavo residual se necesita `role:rounding`, una cuenta de resultados en pesos distinta de banco, cartera y diferencial cambiario.
- Los datos discrepantes y las bajas parciales de un REP agrupado quedan a cargo del contador. No se corrigen pólizas históricas de clientes ni se habilitan empresas automáticamente.
- El laboratorio usa PostgreSQL 17, GoTrue, PostgREST, Storage privado, Edge Runtime y peticiones HTTP locales. SAT y PAC se simulan. El cron se mantiene suspendido y se invoca el procedimiento programado. Quedan fuera la espera real de cinco minutos, el timbrado real y la activación en la nube.
- Las pruebas de interfaz usan sesiones sintéticas ya autenticadas. Los casos SQL de contabilidad se ejecutan con reversión de la transacción. El [procedimiento del laboratorio](../../scripts/puente/README.md) detalla las adaptaciones de los historiales para el replay aislado.

## Reproducción

Preparar los dos árboles hermanos, las imágenes locales y el proceso de loopback según el procedimiento del laboratorio. Usar un laboratorio vacío para la secuencia completa. La ejecución del navegador agrega dos facturas sintéticas. La última consulta sólo lee la conciliación.

```sh
node scripts/puente/local-evidence.mjs --run --direct --out ./evidencia-puente
node scripts/puente/browser/run.mjs --run
node scripts/puente/browser/cutoffs.mjs
node --test scripts/puente/local-evidence.test.mjs
node ../LibrePaq/scripts/test-librecarga-local.mjs
deno test --cached-only --no-config --node-modules-dir=none --sanitize-ops --sanitize-resources supabase/functions/librepaq-sync ../LibrePaq/supabase/functions/librecarga
```

Las comprobaciones de LibreCarga se limitaron a la integración, al historial aislado y a una selección de regresiones financieras y de acceso. Desde LibreCarga en PowerShell se usaron los siguientes filtros.

```powershell
$env:VITE_SUPABASE_URL = 'http://127.0.0.1:58431'
$env:VITE_SUPABASE_PUBLISHABLE_KEY = 'simulacion'
$env:VITE_SUPABASE_ANON_KEY = 'simulacion'
node node_modules/vitest/vitest.mjs run src/features/contabilidad src/__tests__/scripts/drizzle-isolated-history.test.ts --maxWorkers=3 --testTimeout=60000
$casos = rg --files src/features/cobranza src/features/tesoreria src/features/cxp src/lib/access |
  Where-Object { $_ -match '(tipoCambio|cobr.*fx|ajuste|cancel|rep\.|aplica|parcial|redondeo|multimoneda|bancario|saldo|cierre|cerrar-factura|pagoProveedor|Moneda|historico|anula|apertura|roleRouteMatrix).*\.test\.' } |
  ForEach-Object { $_.Replace('\','/') }
node node_modules/vitest/vitest.mjs run @casos --maxWorkers=3 --testTimeout=45000
node node_modules/eslint/bin/eslint.js scripts/puente src/features/contabilidad --max-warnings 0
```
