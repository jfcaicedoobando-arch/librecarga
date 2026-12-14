# Matriz de validación de la integración

Este informe conserva la primera ejecución del laboratorio. Para las versiones actuales de las migraciones y las nuevas pruebas, consultar la [reauditoría de los once hallazgos](regresion-11.md).

El [informe por etapa](resultado-aislado.json) reúne los comandos, duración, huellas de los ejecutores y de las salidas sin cuerpos de documentos ni credenciales. Las referencias Git del informe son las bases de los dos árboles de trabajo locales. Los cambios del puente se probaron en esos árboles.

| Proyecto | Base | Instalación anterior | Con el puente | Instalación directa |
| --- | --- | ---: | ---: | ---: |
| LibreCarga 13.824.117 | [`419427c55fd1`](https://github.com/jfcaicedoobando-arch/librecarga/commit/419427c55fd1ce06a40ea04d4e68e1dc5f589a60) | 485 | 489 | 489 |
| LibrePaq | [`9fbf7b1ba225`](https://github.com/hlopezb83/LibrePaq/commit/9fbf7b1ba2259c624c7633b20dfb9cc284f72f9a) | 58 | 63 | 63 |

Las huellas de los historiales de migración coinciden por proyecto en las dos rutas. Cada ruta ejecutó las regresiones SQL con transacciones revertidas. LibreCarga usa el squash de CI y el laboratorio expone el generador de pgcrypto en el esquema esperado por el squash. LibrePaq anticipa tres tablas documentadas posteriormente y usa la corrección histórica de permisos FIEL. El [procedimiento](../../scripts/puente/README.md) describe estas adaptaciones. Las migraciones anteriores de los repositorios permanecen intactas.

**Límite de la instalación limpia.** En LibrePaq, la migración oficial `20261226000001` intenta modificar un segundo trigger ausente en el historial de Git. El laboratorio condiciona esas dos instrucciones a su existencia y verifica el trigger de partida doble del repositorio antes y después de la migración. Se comprobó el orden de los renglones de las pólizas manuales antes y después de instalar la integración. Para una instalación fuera del laboratorio se debe comprobar la compatibilidad del historial de LibrePaq con el catálogo de destino. Las cinco migraciones nuevas de la integración se numeraron a partir de `20261227000001` para evitar la coincidencia de versiones.

Las [pruebas en Chromium](localhost.md) agregan una segunda etapa tras la verificación de los dos catálogos. Incluyen la revocación desde otra ventana, el cambio de empresa y el redondeo por factura de la migración 0159.

## Cobertura por fase

| Fase | Comprobación y resultado | Evidencia reproducible |
| --- | --- | --- |
| 1 · Empresas y apertura | Código, RFC incompatible, permisos de administrador y socio, empresas con igual RFC aisladas, revocación, fecha inválida, corte, saldos, reintentos y apertura sin duplicidad | `local-boundaries.mjs`, `local-integration.mjs`, SQL de ambos ERP y pruebas de propuestas |
| 2 · Comprobantes | Venta PPD con XML privado, Bóveda, importe, IVA, póliza y acuse por HTTP. PUE, compras, créditos, sustitución por UUID, cancelación, IVA mixto, descuentos y retenciones probados en lectores y motor | `local-sale.mjs`, `sources_test.ts`, `tests/librecarga-e2e.ts`, `tests/librecarga-propuestas.test.ts` |
| 3 · Tesorería | Depósito real de prueba con pago parcial, conciliación BBVA, REP tardío, cancelación y dinero por identificar. Lotes, aplicación a varias deudas, anticipos, devoluciones y ajustes en pruebas de fuente y motor | `local-collection.mjs`, `local-review-collection.mjs`, `tests/librecarga-cobro-e2e.ts`, SQL y pruebas de propuestas |
| 4 · Monedas | USD 25 a TC 20 cotejado con MXN 500. Corrección a MXN 600 mediante inversa y cancelación. Auxiliar EUR, diferencial documentado y traspaso entre monedas. Gasto extranjero sin XML de USD 2,000 a TC 18.50 con PDF y póliza por MXN 37,000 | SQL de recepción, fuentes, motor, `local-foreign.mjs`, `librecarga-foreign-e2e.ts` y `local-foreign-integrity.mjs` |
| 5 · Logística | Embarque, modalidad, segmentos y rentabilidad. Devengo de 125, cambio a 150 y baja desde la operación. Crédito parcial, distribución, costos, seguro ligado, comisiones y fondos de terceros en SQL y motor | `local-integration.mjs`, `local-correction.mjs`, pruebas de distribución y de fuentes |
| 6 · Cierre | Se detectan las diferencias de la factura antes de su aprobación. Conciliación por documento y expediente, consulta de cinco auxiliares y pendientes. Cuatro cortes con igualdad al centavo | `local-sale.mjs`, `local-review-collection.mjs`, `local-review.mjs` y pruebas de la interfaz |
| 7 · Recuperación | Pausa, reanudación, confirmación perdida después de guardar, envíos y aprobaciones concurrentes, cursor, rechazo, secuencia de versiones, aislamiento y periodo cerrado. La recepción de las 17 clases con diagnóstico dejó intacto el diario | `local-contract.mjs`, `local-review.mjs`, `local-evidence.mjs` y `local-replay-direct.mjs` |

Los escenarios de negocio se distribuyeron entre SQL, pruebas de dominio, componentes y recorridos HTTP. Las 17 clases usan el contrato real por HTTP. Los recorridos completos con aprobación cubren la compra extranjera, la venta, el devengo, el cobro, el REP y sus correcciones. Los demás casos de la matriz tienen la cobertura indicada en su fila.

## Empresas con y sin LibreCarga en una misma instalación

El recorrido de 27 etapas incluye una empresa creada en LibrePaq antes de aplicar el puente. La prueba inicia sesión por GoTrue y usa la API normal de PostgREST para comparar la Bóveda y el diario antes y después. Los datos son sintéticos.

| Caso | Resultado y prueba |
| --- | --- |
| Empresa independiente | Conservó el CFDI de 116 MXN, el comprobante extranjero manual de 25 USD con folio LC-725 y el gasto nacional de caja de 45 MXN. La primera póliza manual se mantuvo aprobada y el mismo usuario registró la segunda con `upsert_poliza_atomic`. Cargos y abonos acumulados de 90 MXN por lado. Sin vínculos, propuestas, PDF importados ni eventos de sincronización. `local-independent.mjs --base` y `local-independent.mjs`. |
| Permisos por empresa | La edición normal de periodo funciona. La edición directa del indicador y las equivalencias sin activar se rechazan. Se deniega la activación al contador y al propietario de otra empresa. Activar una empresa deja a las demás desactivadas. `local-integration.mjs` y `local-boundaries.mjs`. |
| Desactivación y nueva vinculación | Se invalidan códigos y credenciales. La siguiente sincronización retira la credencial del origen. Reactivar exige otro código. En una transacción revertida se bloquearon la recepción y la aprobación de una propuesta pendiente, se ocultó la bandeja y el contador conservó acceso a la póliza y al PDF en Storage. `local-boundaries.mjs` y `local-foreign-integrity.mjs`. |
| Menú, visor y motor | El menú recupera las opciones habituales al cambiar de empresa. El visor de los comprobantes manuales conserva sus acciones. Una consulta fallida de CFDI relacionados conserva el comportamiento previo en notas de crédito y REP. Sólo la integración exige el éxito de esa consulta. `tests/librecarga-opcional.test.ts` y `tests/librecarga-pdf.test.tsx` en LibrePaq. |

## Gasto extranjero PC-FOREIGN-827

La compra del 22 de noviembre de 2026 se capturó por PostgREST en LibreCarga con el embarque marítimo `ELIMP00827`. Las funciones locales transportaron el PDF. El contador usó las mismas funciones de previsualización, descarga y aprobación que consume la interfaz.

| Momento | Resultado comprobado |
| --- | --- |
| PDF subido sin vincular | Compra bloqueada con diagnóstico. Sin asiento ni acceso implícito a archivos de la carpeta. |
| PDF vinculado | Nueva versión. Se interrumpió la respuesta después de guardar y se recuperó el acuse del evento. |
| Revisión | PDF descargado con la sesión del contador. Cero documentos definitivos y cero pólizas de la compra. |
| Aprobación | Un documento extranjero con XML vacío y una póliza con dos partidas. Costo de flete y CxP por 37,000 MXN a cada lado. Se conservaron USD 2,000 y TC 18.50. |
| Bóveda | Los 628 bytes de la muestra coinciden con el archivo de origen. SHA-256 `61d585788e9d0b5a34dcab2059b4bc3f701ceb7da0e0ce2dbf6e59c1bbceef45`. |
| Reenvío y controles | Dos reenvíos simultáneos devolvieron la misma póliza. Se rechazaron el cambio de bytes, MIME ajeno, hash sin adjunto, sobrescritura, proveedor ajeno y segundo registro del mismo folio. Acceso denegado para anónimos y para el propietario de una segunda empresa con el mismo RFC. |
| Conciliación | Ambos ERP cerraron la comparación al 30 de noviembre con CxC 116, CxP 37,000, banco 58, ingresos 100 y costos 37,000 MXN. El banco conserva el saldo del caso PC724. |

La prueba usa empresas y un PDF sintéticos. La detección por MIME, inicio, fin y huella verifica formato básico e integridad de transporte. La revisión del contenido y del proveedor corresponde al contador.

## Cuatro cortes de la venta PC724

Importes en MXN. Las cinco métricas del tablero coinciden entre las dos bases en cada corte. El IVA cobrado y la cuenta por aplicar se comprueban en las partidas de LibrePaq.

| Fecha de la operación sintética | CxC | Banco | Ingresos | IVA cobrado | Depósito por aplicar |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 nov 2026 · factura PPD | 116 | 0 | 100 | 0 | 0 |
| 11 nov · depósito parcial | 58 | 58 | 100 | 0 | 0 |
| 13 nov · timbrado simulado del REP | 58 | 58 | 100 | 8 | 0 |
| 16 nov · cancelación del REP | 116 | 58 | 100 | 0 | 58 |

La factura generó tres partidas por un total de 116 en cada lado. El XML de pago tardío sólo reclasificó IVA. La cancelación reabrió la deuda y permitió al contador registrar el abono desvinculado en la cuenta de cobros por identificar. El control final vuelve a consultar las fechas anteriores después de registrar las correcciones.

## Repetición

Preparar los dos repositorios como directorios hermanos con sus dependencias instaladas mediante `bun install --frozen-lockfile`. El [README del laboratorio](../../scripts/puente/README.md) documenta imágenes, loopback, precondiciones y puntos de restauración. Desde LibreCarga, `node scripts/puente/local-evidence.mjs --plan --direct` muestra todas las etapas sin tocar Docker. En un laboratorio nuevo ejecutar `node scripts/puente/local-evidence.mjs --run --direct`. Se detiene en el primer fallo. La última etapa coteja las huellas de la actualización y de la instalación directa.

Las seis primeras filas conservan las regresiones de referencia de las entregas anteriores. Las siguientes incluyen las pruebas de activación opcional y las correcciones verificadas en localhost. Algunas suites se solapan.

| Control complementario | Resultado |
| --- | --- |
| LibreCarga · historial Drizzle, visibilidad y navegación | 406 pruebas en 19 archivos |
| LibreCarga · finanzas, cartera, documentos y módulo de contabilidad | 382 pruebas en 38 archivos |
| LibreCarga · regresión adicional de los módulos financieros y operativos relacionados | 1,141 pruebas en 147 archivos |
| LibreCarga · historial de Drizzle y contabilidad, repetición de la corrección de PDF | 286 pruebas en 2 archivos |
| LibreCarga · adjuntos, documentos y PDF en CxP | 107 pruebas en 17 archivos |
| LibreCarga · Contabilidad → LibrePaq y regresiones del PR #647 | 51 pruebas en 7 archivos |
| LibreCarga · módulo de integración tras las correcciones de navegador | 9 pruebas de interfaz y permisos |
| LibreCarga · historial aislado hasta la migración 0159 | 282 pruebas de orden, huellas y separación del historial de CI |
| Chromium · dos aplicaciones con almacenamiento y sesiones locales | 5 recorridos, incluidas dos facturas extranjeras distintas. [Evidencia](resultado-navegador.json) |
| Edge · XML, cartola, PDF, multipart y reintentos | 16 pruebas de LibreCarga y 4 de LibrePaq en Deno |
| Laboratorio · orden y aislamiento de los ejecutores | 4 pruebas de Node |
| LibrePaq · suite Bun, incluido el motor, la revisión y las cuatro pruebas de recepción también ejecutadas en Deno | 1,448 pruebas en 240 archivos |
| PostgreSQL 17 · regresiones transaccionales | 28 comprobaciones en LibreCarga y 31 en LibrePaq |
| Estáticos | TypeScript y compilación de ambas aplicaciones, Deno en funciones y archivos nuevos de LibrePaq |

Pruebas de referencia y comandos para repetir el alcance local de LibreCarga en PowerShell.

```powershell
bun run typecheck
bun run build
$actualizacion = @(git diff --name-only 419427c55fd1^ 419427c55fd1 | Where-Object { $_ -match '\.test\.tsx?$' })
node node_modules/vitest/vitest.mjs run src/features/contabilidad @actualizacion --maxWorkers=2 --testTimeout=45000
node node_modules/vitest/vitest.mjs run src/__tests__/scripts/drizzle-isolated-history.test.ts src/features/contabilidad --maxWorkers=3 --testTimeout=45000
bun run vitest run src/__tests__/scripts/drizzle-isolated-history.test.ts src/lib/access/__tests__ src/hooks/layout/__tests__ --maxWorkers=2 --testTimeout=45000
bun run vitest run src/lib/financial/__tests__ src/lib/domain/__tests__/cfdiXmlMeta src/features/contabilidad src/features/cobranza/lib src/features/cxp/lib src/features/tesoreria/lib src/features/facturacion/lib src/features/reportes/lib src/lib/query/__tests__/keys --maxWorkers=4
$extra = rg --files src/features/cxp src/features/facturacion src/features/tesoreria src/features/cobranza src/features/comisiones src/features/reportes | Where-Object { $_ -match '\.test\.ts$' -and $_ -match '(Histor|fiscal|nc|rep\.|cfdi|cambio|moneda|aplica|cancel|pago|documen|anticipo|transfer)' -and $_ -notmatch '\\lib\\' } | ForEach-Object { $_.Replace('\','/') }
node node_modules/vitest/vitest.mjs run @extra --maxWorkers=4 --testTimeout=45000
deno test --no-config --node-modules-dir=none --sanitize-ops --sanitize-resources supabase/functions/librepaq-sync ../LibrePaq/supabase/functions/librecarga
$adjuntos = rg --files src/features/cxp | Where-Object { $_ -match '(?i)(cfdi|pdf|adjunt|ProveedorSection).*\.test\.tsx?$' } | ForEach-Object { $_.Replace('\','/') }
node node_modules/vitest/vitest.mjs run @adjuntos --maxWorkers=3 --testTimeout=45000
node --test scripts/puente/local-evidence.test.mjs
```

En LibrePaq ejecutar `node scripts/test-librecarga-local.mjs`, `bun run typecheck` y `bun run build`. En Windows el build de Vite se ejecutó con `bun --bun vite build` y la variable `VITE_CONFIG_NATIVE_IGNORE_WARNING=true`. La suite heredada usa el servidor de pruebas HTTP local que responde PGRST202 para el flujo de compatibilidad de CI. El recorrido integral usa GoTrue, PostgREST, Storage privado y las dos funciones reales en contenedores.

## Alcance y restricciones del laboratorio

- Red Docker interna con gateways de prueba en loopback. Se simularon SAT y PAC. Correo y notificaciones externas quedaron aislados. El programador de PostgreSQL se mantiene detenido. La prueba verifica el intervalo registrado de cinco minutos y ejecuta la acción autenticada por HTTP.
- La validación de LibreCarga cubrió los módulos relacionados con el cambio. La matriz identifica las pruebas seleccionadas. Los casos de navegación de ambos sistemas tienen pruebas de componentes, de permisos y de compilación.
- Una factura previa al corte, cancelada después y sin póliza original acreditada, exige revisar conjuntamente apertura y baja. Un REP agrupado que sólo acredita parte del importe se detiene hasta cotejarlo.
- Los resultados describen exclusivamente datos de prueba. La habilitación por empresa y cualquier migración o publicación en producción requieren una autorización posterior.
