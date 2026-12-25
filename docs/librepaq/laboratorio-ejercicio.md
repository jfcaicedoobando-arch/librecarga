# Pruebas locales de un ejercicio anual

Usa las dos copias de trabajo del puente, LibreCarga y LibrePaq, en carpetas hermanas. Inicia el laboratorio desechable con `node scripts/puente/local-evidence.mjs --run --direct` y conserva sus servicios para los casos siguientes. Esa preparación requiere el entorno de Docker del puente libre. Si existen instancias de trabajo, consérvalas y utiliza un entorno separado.

Los programas comprueban el laboratorio local. Para el histórico exigen red interna, cron inactivo y registro de migraciones de prueba. Los datos de la empresa y las exportaciones del diario se mantienen fuera del repositorio.

## Ejercicio sintético reproducible

Ejecuta estas órdenes desde la raíz de LibreCarga con ambas bases y las funciones locales activas.

```sh
node scripts/puente/year-control.mjs
node scripts/puente/year-http.mjs
```

- El primer programa usa cálculos independientes en centavos, las consultas de conciliación de ambos ERP y transacciones reversibles. Comprueba cinco rubros por doce periodos. Incluye arrastre, saldos iniciales, moneda original, bancos desde agosto, un gasto exclusivo del receptor, errores que se compensan y un diciembre parcial. El último día del año es un caso de prueba aparte.
- El segundo crea dos empresas de prueba con los mismos antecedentes contables. Compara la semilla mensual con la anual, incluidas decisiones, claves de negocio, partidas, impuestos y saldos. Ejerce correcciones, baja, cobros de otro mes, periodos cerrados, pérdida de acuse, repeticiones y reconexión. Los identificadores generados son diferentes entre empresas. Las credenciales quedan dentro del laboratorio.
- Los escenarios de concurrencia, sustitución fiscal, permisos, expedientes y clientes sin integración se ejecutan también en las pruebas SQL y del navegador del puente.

## Reproducción privada con datos enmascarados

Para un histórico del ejercicio 2026 utiliza la misma proyección local en las dos órdenes de PowerShell.

```powershell
Get-Content -Raw -LiteralPath $proyeccion | node scripts/puente/year-masked.mjs
if ($LASTEXITCODE) { throw 'Falló la entrega' }
Get-Content -Raw -LiteralPath $proyeccion | node scripts/puente/year-masked-cutoffs.mjs
if ($LASTEXITCODE) { throw 'Falló la recuperación' }
```

El JSON se genera fuera del repositorio. Debe contener arreglos de objetos planos. Sustituye todos los identificadores por UUID aleatorios estables en la misma extracción. Reemplaza las referencias con etiquetas hexadecimales de 18 caracteres. Omite RFC reales, nombres, XML, credenciales, texto libre y archivos adjuntos. Los importes permanecen confidenciales incluso después de esta transformación.

| Campo | Contenido de cada elemento |
| --- | --- |
| `items` | Identidad `id`, tipo `kind`, fecha `d`, divisa `cur`, importe `a`, estado `state`, referencias `u` y `ref` si existen. Las banderas `issue`, `foreign_doc`, `blocked_tc` y `expected` describen las restricciones y los vínculos previamente comprobados. |
| `docs` | UUID sustituido `u`, fecha `d`, tipo `kind`, dirección `dir`, divisa `cur`, paridad `rate`, total `a`, estatus `s`, método `method`, referencia `ref` y póliza `p` si existe. |
| `extra` | Metadatos de la Bóveda sin asiento asociado, con el formato de documentos. |
| `journals` | Identificador `id`, tipo `tipo`, folio de prueba `f`, fecha `d`, UUID sustituido `u` y revisión `s`. |
| `lines` | Póliza `p`, grupo contable `c` de tres dígitos, cargo `dr`, abono `cr` y UUID sustituido `u`. |

La primera orden coloca sobres preparados en la cola local y los entrega por ambas funciones Edge. Es una reproducción de entregas con datos limitados. Para probar la extracción nativa se utilizan las pruebas sintéticas y la auditoría histórica. Una nota de baja sin fecha verificable queda retenida. Un gasto sin PDF, una operación bancaria sin soporte o un devengo sin expediente tampoco se aprueban.

Cada ruta verifica que los acuses coincidan en ambas bases y que el diario conserve sus partidas. Después vuelve a entregar diez veces cada mensaje al receptor SQL con su ID original. Los ensayos de transporte y recuperación del cursor se ejecutan aparte en `year-http.mjs`.

La segunda orden compara los dos últimos juegos completos de acuses, restaura copias desechables de ambas bases para enero, agosto y diciembre y excluye los documentos posteriores al corte en la empresa de prueba. Omite el planificador pg_cron en las copias secundarias. Comprueba el número de migraciones, reproduce los eventos y compara cada mes disponible con las dos rutas originales. Elimina las bases secundarias al terminar. Los respaldos temporales permanecen dentro de los contenedores desechables hasta retirarlos con sus volúmenes.

## Interpretación

Dos rutas idénticas demuestran repetibilidad. Una conciliación del ejercicio requiere además saldos iniciales, auxiliares, aplicaciones, extractos, comprobantes completos, fechas reales de cambios y revisión del contador. La falta de evidencia se presenta como N/D. Mantén separados los controles del mayor, los cruces parciales entre ERP y la simulación.
