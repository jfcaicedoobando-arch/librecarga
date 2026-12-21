# Integración contable en aislamiento

## Versiones mixtas

El laboratorio identifica el productor con soporte de devengos por la migración 0210 y el receptor por la 20261229000013. Con las dos ramas alineadas exige igualdad de contrato y lector de PDF. Durante la transición solo admite los cinco campos opcionales conocidos y las dos revisiones exactas del lector. Los recorridos de archivo siguen verificando los bytes entregados.

Con LibreCarga anterior y LibrePaq nuevo se comprueba primero que el evento real sin desglose sea rechazado al aprobar, permanezca pendiente y deje intacto el diario. Para probar además la recuperación, el laboratorio prepara una segunda versión sintética del concepto de prueba, comprueba su importe en origen y la ausencia de facturas y la entrega por la misma cola. Las dos ramas nuevas deben completar el recorrido con su propio desglose. El caso sintético no acredita que un productor antiguo pueda aprobar devengos sin actualizarse.

Para liberar, actualizar primero el origen y validar las entregas con soporte antes de habilitar la aprobación de provisiones en el receptor.

Para las pruebas de las aplicaciones en Chromium, ver [escenarios de navegador](../../docs/librepaq/localhost.md). Ejecutarlas después del recorrido completo, ya que agregan dos facturas de prueba y sus pólizas al catálogo local.

El laboratorio conecta LibreCarga y LibrePaq mediante dos gateways, dos bases PostgreSQL 17, dos GoTrue, dos PostgREST, dos Storage y dos Edge Runtime. Las imágenes se usan con `--pull=never`. Cada contenedor pertenece exclusivamente a la red interna Docker `pc-puente-interno`. Las tareas de pg_cron están suspendidas desde el arranque de los servidores. Las claves y las identidades del laboratorio son sintéticas y conocidas.

Desde el worktree de LibreCarga, sitúa el de LibrePaq como directorio hermano. Ejecuta `node scripts/puente/local-loopback.mjs` en una terminal dedicada. Publica sólo en 127.0.0.1 y transporta las conexiones por el canal local Docker. Mantén esa terminal abierta durante la prueba.

```sh
node scripts/puente/local-services.mjs core
node scripts/puente/local-replay.mjs lc --base
node scripts/puente/local-replay.mjs lp --base
node scripts/puente/local-check.mjs --base
node scripts/puente/local-independent.mjs --base
node scripts/puente/local-replay.mjs lc
node scripts/puente/local-replay.mjs lp
bun run scripts/puente/bundle-edges.ts
node scripts/puente/local-services.mjs edge
node scripts/puente/local-check.mjs
node scripts/puente/local-fixtures.mjs lc lp
node scripts/puente/local-storage.mjs
node scripts/puente/local-sql.mjs
node scripts/puente/local-integration.mjs --lost-ack --correction
node scripts/puente/local-boundaries.mjs
node scripts/puente/local-contract.mjs
node scripts/puente/local-sale.mjs
node scripts/puente/local-collection.mjs receipt
node scripts/puente/local-review-collection.mjs receipt
node scripts/puente/local-collection.mjs rep
node scripts/puente/local-review-collection.mjs rep
node scripts/puente/local-collection.mjs cancel
node scripts/puente/local-review-collection.mjs cancel
node scripts/puente/local-foreign.mjs
node scripts/puente/local-foreign-integrity.mjs
node scripts/puente/local-regression.mjs
bun scripts/puente/local-adjustment.mjs
bun scripts/puente/local-rounding.mjs
bun scripts/puente/local-rounding.mjs --last-cent
node scripts/puente/local-independent.mjs
```

Las dos ejecuciones de `local-independent.mjs` usan una empresa sin LibreCarga. La primera guarda tres comprobantes y una póliza antes de migrar. La segunda comprueba los mismos registros y genera otra póliza cuando otra empresa ya sincronizó. El control del PDF incluye una desactivación dentro de una transacción que se revierte al terminar.

| Servicio | LibreCarga | LibrePaq |
| --- | --- | --- |
| API de prueba | http://127.0.0.1:58431 | http://127.0.0.1:58441 |
| PostgreSQL | 127.0.0.1:58432 | 127.0.0.1:58442 |

## Gasto internacional sin XML

El caso PC-FOREIGN-827 parte del estado final de PC724. En una instalación limpia prueba la recepción sin adjunto vinculado, la recuperación al adjuntar, un corte de la respuesta del gateway, la revisión y la aprobación. El segundo comando comprueba el archivo inmutable, MIME, huella, permisos, concurrencia y guardas de aprobación. Usa el PDF sintético creado por el primer comando. Tras aprobar se pueden repetir ambos comandos para comprobar la idempotencia.

## Evidencia por comprobación

La opción predeterminada muestra las etapas y sus comandos. Se puede consultar el plan mientras otro equipo trabaja con el laboratorio.

~~~sh
node scripts/puente/local-evidence.mjs --plan --direct
~~~

Para ejecutar desde cero se necesitan las imágenes locales de ambos proyectos, Node, Git, Bun, las dependencias de ambos worktrees y la terminal de loopback ya abierta. El ejecutor comprueba que los doce nombres del laboratorio estén disponibles antes de crear recursos. El directorio indicado debe ser nuevo y su padre debe existir. Si se omite el directorio, usa una carpeta temporal y muestra su ubicación.

~~~sh
node scripts/puente/local-evidence.mjs --run --direct --out ./evidencia-puente
~~~

El archivo **resultado.json** guarda los SHA de Git, las huellas de los ejecutores, el comando de cada etapa, el tiempo, el código de salida y las huellas de las salidas. Se actualiza después de cada comando. Al primer fallo registra la etapa y deja las restantes pendientes. La prueba de cobro sigue la factura PPD local. Alterna el registro de LC y la revisión contable de LP para el cobro, el REP y su cancelación. El timbrado y su cancelación usan respuestas fiscales sintéticas.

## Replay directo independiente

~~~sh
node scripts/puente/local-replay-direct.mjs --plan
node scripts/puente/local-replay-direct.mjs --run
~~~

La ejecución directa usa nombres con UUID, una red interna sin puertos publicados y dos catálogos PostgreSQL 17 efímeros con Auth y Storage. No requiere el puente loopback. Cada catálogo arranca vacío y recibe todo el historial de su worktree en una pasada. Las dos suites SQL de negocio terminan con ROLLBACK. Al terminar, el ejecutor retira los recursos temporales identificados por su UUID y etiqueta. Los historiales emiten el recuento y una huella SHA-256 del listado ordenado de rutas y huellas SQL. Al seleccionar la opción **--direct** del ejecutor principal, éste comprueba que ambas huellas coincidan entre la instalación directa y la actualización desde las versiones anteriores.

El replay inicial fija los SHA `5a6474a1126d` y `9fbf7b1ba225`. El siguiente paso comprueba las huellas guardadas y aplica las migraciones adicionales de cada worktree. LibreCarga usa el squash, las listas de excepciones y el orden de Drizzle de su CI. También usa el propietario postgres y las ACL iniciales del squash. La imagen instala pgcrypto en extensions, por lo que el laboratorio resuelve la llamada histórica `public.gen_random_bytes` con el mismo generador nativo.

El historial de LibrePaq requiere tres ajustes de compatibilidad en una instalación nueva. El ejecutor los aplica sólo en el laboratorio y conserva los archivos originales.

- La migración 20261029 presupone tablas creadas fuera de banda. El laboratorio anticipa sus tres definiciones de 20261223.
- La migración 20261109 menciona dos columnas FIEL inexistentes en su GRANT y 20261112 identifica ese error. El laboratorio usa exclusivamente el GRANT corregido antes de continuar con el resto del archivo.
- La migración `20261226000001_pr7_review_parity_fixes.sql` presupone un segundo trigger de partida doble, `trg_enforce_poliza_movements_double_entry`. Sin el ajuste, el replay de Git se detuvo en esa instrucción después de 57 migraciones. El ejecutor condiciona únicamente la desactivación y reactivación de ese trigger a su existencia. Comprueba antes y después que `trg_enforce_poliza_balanced` esté activo y ejecute `enforce_poliza_balanced()`. La prueba de empresa independiente comprueba el orden persistido de cada cargo y abono con `line_position`.

La huella identifica los archivos originales del repositorio. El informe también guarda la huella del ejecutor con esos ajustes. El laboratorio rechaza números de versión duplicados aunque los nombres SQL difieran. La integración usa las migraciones Drizzle `0157` a `0177` en LibreCarga y la serie `20261227000001` a `20261227000028` (sin versión 16) en LibrePaq.

El módulo `local-fixtures.mjs` exporta `login`, `call` y `fixture`. Los usuarios de prueba son lc-admin y lc-admin-b en LibreCarga, y lp-owner, lp-contador y lp-owner-b en LibrePaq. Cada empresa usa el mismo RFC sintético con un propietario distinto. Para inspeccionar una base, usa `docker exec -it pc-lc-db psql -U postgres -d postgres` o el contenedor `pc-lp-db`.

La prueba de pérdida del acuse se ejecuta al entregar por primera vez el devengo. La prueba de corrección edita el concepto de origen mediante la RPC del embarque, verifica la reversión y termina dando de baja ese concepto de prueba. Ejecuta ambas en una instalación limpia. Para repetir desde cero conservando la evidencia anterior, termina las operaciones en curso, ejecuta `node scripts/puente/local-checkpoint.mjs nombre` y repite la secuencia desde `local-services.mjs core`. Un contenedor con etiqueta ajena o un nombre de checkpoint ocupado interrumpe el procedimiento antes de detener servicios.

## Regresión de los 19 hallazgos

Tras ejecutar `local-evidence.mjs --run --direct` con éxito, mantener el laboratorio en marcha y ejecutar desde LibreCarga los tres comandos siguientes.

```powershell
node scripts/puente/browser/run.mjs --run
node scripts/puente/browser/cutoffs.mjs
node scripts/puente/regresion19/run.mjs
```

El primero crea dos gastos sintéticos, descarga los PDF y verifica las aprobaciones en Chromium. El segundo consulta ocho fechas de corte. El tercero comprueba las migraciones finales, vuelve a probar ventas, compras y tesorería en transacciones con reversión, crea una pareja de empresas sintéticas para probar los acuses y la deja en pausa. El resumen se guarda en `test-results/puente-browser/regresion19.json`. Ver [matriz y límites](../../docs/librepaq/regresion-19.md).

### Integridad contable posterior a la aprobación

Después de preparar ambos árboles y ejecutar el recorrido de navegador, ejecutar en serie `node scripts/puente/regresion17/run.mjs`. Usa el mismo embarque y el mismo diario de demostración que regresion19. El recorrido de red crea otra empresa aislada, verifica la edición de concepto, la reconexión y los acuses, y deja su enlace en pausa. El [informe A01–A17](../../docs/librepaq/regresion-17.md) describe la preparación y el alcance.

## Regresión de cierre

Después de A01–A17 ejecuta `node scripts/puente/regresion15/run.mjs`. Conserva ambos árboles como hermanos, las dos compilaciones de navegador y las empresas de la demo. El ejecutor comprueba el aislamiento de los servicios y exige PostgreSQL 17 con las tareas de cron suspendidas. Incluye 15 hallazgos y dos controles de LibrePaq sin conexión. Consulta la [matriz AF-01 a AF-15](../../docs/librepaq/regresion-15.md) y el resultado local `test-results/puente-regresion15/resultado.json`.

## Administración de las integraciones

Al terminar las series anteriores, ejecuta `node scripts/puente/admin/run.mjs` desde LibreCarga. Usa las compilaciones de Chromium y los dos entornos locales. No ejecutes otros recorridos al mismo tiempo. El ensayo crea su propia empresa y organización, compara todas las pólizas y sus partidas antes y después e interrumpe a propósito un solo acuse del gateway interno.

La prueba de permisos utiliza sesiones reales de GoTrue de usuarios sintéticos, incluidos dos administradores de plataforma con un segundo rol empresarial. Las pruebas de suspensión y reintento comprueban los dos sentidos, el seguimiento de alertas, la revisión del contador y los comandos repetidos. Chromium recorre ambos paneles en 1440 y 390 píxeles y comprueba la restricción durante Modo Soporte.

El resultado y las capturas se guardan en `test-results/puente-admin/`. El informe de CI requiere las siete etapas y la conservación del diario. Las capturas permanecen en el equipo local. El contenedor efímero de PostgreSQL de LibreCarga se inicia con `autovacuum=off` para que las estadísticas de Auth permanezcan estables durante la comparación del catálogo de las migraciones PNL.

## Pruebas en GitHub Actions

En un PR a `main`, LibreCarga valida el catálogo y las pruebas de evidencias sin credenciales. Si cambian las migraciones, las pruebas SQL o `scripts/puente/`, el trabajo **SQL and RLS** también reconstruye LibreCarga en un PostgreSQL 17 nuevo y ejecuta las pruebas `supabase/tests/librepaq_*.sql`. Para repetir sólo esta parte desde LibreCarga con Docker local, ejecuta los siguientes comandos.

```sh
node --test scripts/puente/local-evidence.test.mjs
node scripts/puente/ci-images.mjs lc
node scripts/puente/local-replay-direct.mjs --run --lc
```

Para validar las dos revisiones juntas, una vez disponible el workflow en `main`, abre **Actions → LibreCarga y LibrePaq · integración aislada → Run workflow**. Selecciona `main` como rama del workflow e indica los SHA completos de los dos commits revisados que incluyen el puente. Si dejas vacío `librecarga_sha` se usa el commit de `main` al iniciar la ejecución. El segundo repositorio es `hlopezb83/LibrePaq`. El acceso es público de solo lectura. Si cambia la visibilidad, detener el piloto hasta revisar las credenciales. Para la ejecución local completa definir `PUENTE_CASES` con la ruta absoluta de un archivo nuevo. Ver [guía de homologación](../../docs/ci/homologacion.md).

El laboratorio crea servicios temporales con datos de prueba. Ejecuta en orden la actualización desde las bases de referencia, la comparación contra instalaciones limpias, Chromium, los ocho cortes, las 19 regresiones, A01–A17, AF-01–AF-15 y la serie administrativa. Un paso fallido impide dar por aprobado el recorrido. El artefacto `puente-contable` conserva durante siete días un resumen de revisiones y cobertura en `ci.json`. El paso fallido se identifica en el registro del trabajo. No se publican documentos ni volcados de las bases.

## Comprobación por evento y reintentos

El laboratorio verifica el cargo y el abono de la venta, el cobro parcial, el REP y la factura extranjera. Antes de la aprobación busca cualquier póliza con la clave del evento. Tras aprobar exige una sola póliza de la empresa y el mismo identificador en el acuse de LibreCarga. Al recoger el REP se repite la sincronización y se comprueba que los ocho pesos de IVA se reclasifiquen sin otra partida de banco.

Si falla, conserva la evidencia de ambos commits y revisa primero el evento y su desglose en el entorno aislado. En LibrePaq, ejecuta las pruebas de lectura de CFDI con `LIBREPAQ_DB_PATH=:memory: bun test tests/cfdi-lecturas.test.ts`. Un JSON ilegible debe detener el cálculo antes de usar el total del encabezado. Repite la ejecución completa en ambos repositorios después de corregir el origen.

## Revisión de honorarios con datos anonimizados

Ejecuta el ensayo en el laboratorio aislado, con el puente instalado en ambos ERP y la migración de reclasificación de LibrePaq. Requiere Docker local, red interna y cron inactivo. Mantén los datos fuera del repositorio. No uses una exportación SQL, XML originales, RFC, folios o nombres reales.

```powershell
Get-Content -Raw -LiteralPath $historiaAnonima | node scripts/puente/local-history-audit.mjs
Get-Content -Raw -LiteralPath $revisionAnonima | node scripts/puente/local-reclassification.mjs
```

La primera entrada usa la proyección histórica de ambos ERP. La segunda conserva sus `docs`, `journals` e `items` y sustituye las cuentas agregadas por el detalle de las partidas.

| Campo | Contenido |
|---|---|
| `lines` | Partidas del diario. `p` es la póliza, `u` el UUID sustituido, `c` el código completo de la cuenta y `dr` y `cr` los cargos y abonos en pesos. |
| `accounts` | Cuentas afectables con `code`, `type`, `nature`, `currency` y `satGroupCode`. |
| `review` | Una fila por UUID con una sola partida en 601-01-003. Incluye `u`, proveedor ficticio `supplier` con formato ZZZ010101NNN, saldo firmado `mxn` en centavos, subtotal `sub` y `discount` en moneda de origen, indicador booleano `pilot` y `lines`. |
| `review[].lines` | Por concepto usa etiqueta sintética `label`, clave de ocho dígitos `code`, importe `a` y descuento `discount`. Mantén las diferencias entre conceptos sin copiar textos privados. |

Usa identificadores sustituidos consistentes y referencias en hexadecimal de 18 caracteres. Marca de uno a 25 casos de prueba de flete terrestre, clave 78101802, con compra activa y coincidencia única en fecha, total, moneda y UUID. El simulador crea una regla temporal hacia 501-01-001, reenvía eventos, recorre todas las páginas, prueba aprobación y reversión repetidas y compara el diario original y los comprobantes. El ensayo termina con `ROLLBACK`. El resultado `open` permite revisión individual y nunca equivale a aprobación contable.

## Provisiones, comisiones y revisión por causa

Usa las dos bases desechables y las aplicaciones compiladas del puente. Termina las otras pruebas de navegador y de escritura antes de ejecutar esta secuencia. La primera prueba compara conteos antes y después de cada transacción. Las demás dejan dos empresas de prueba y una aprobación de laboratorio, que se descartan al retirarlo.

```powershell
Get-Content -Raw -LiteralPath $historiaAnonima | node scripts/puente/local-accrual-replay.mjs
Get-Content -Raw -LiteralPath $historiaAnonima | node scripts/puente/local-review-sample.mjs
node scripts/puente/browser/accrual-review.mjs --built
Get-Content -Raw -LiteralPath $historiaAnonima | node scripts/puente/browser/accrual-origins.mjs --built
```

La proyección usa sólo `items` con `kind` igual a `accrual_income` o `accrual_cost`, UUID sustituidos en `id`, fecha de 2026 en `d`, importe positivo en `a`, moneda en `cur` y estado `active` o `pending`. La relación pendiente se reproduce en ingresos sin proforma. El expediente, la paridad de prueba en USD, los terceros y las 97 comisiones son sintéticos. El ensayo contrasta la semilla anual con la lectura individual, verifica las asignaciones, descarta los 95 ceros iniciales y comprueba dos entregas a LibrePaq sin cambiar el diario. Las regresiones COM-01 y A07 cubren los cobros de vendedor y broker y las liquidaciones por transferencia y efectivo.

El último recorrido requiere ingresos pendientes. Crea una empresa adicional para comprobar el bloqueo de la previsualización, el enlace al expediente y la navegación a la comisión de un cobro de control. Su diario permanece vacío.

Para el recorrido HTTP se necesitan al menos 21 costos activos en MXN y nueve en USD. El operador de prueba vincula otra empresa de laboratorio. Chromium compara el diagnóstico de los mismos 30 eventos por separado y por causa, con un ejemplo y dos páginas de afectados. La duración mide interacción automatizada local. La exclusión aparta una versión durante la revisión. La equivalencia se configura para la empresa y el contador sigue aprobando cada propuesta individualmente. El ensayo exige una sola póliza balanceada después de la acción de aprobar.
