# Correcciones de cierre de LibreCarga y LibrePaq

13 de diciembre de 2026 · Laboratorio local con empresas sintéticas

Pasaron los 15 casos de la auditoría de cierre, incluidos los seis bloqueantes, y los dos controles de una empresa sin integración. La evidencia corresponde a los cambios locales sobre LibreCarga `419427c55fd1` y LibrePaq `9fbf7b1ba225`. Esas revisiones identifican las bases de trabajo. Los cambios siguen pendientes de revisión en GitHub y autorización de despliegue.

## Matriz de regresión

Los nombres de la última columna corresponden a archivos de [regresion15](../../scripts/puente/regresion15/). Los importes están en MXN salvo indicación.

| Caso | Resultado comprobado | Prueba |
|---|---|---|
| AF-01 · P1 | Se bloquean aplicaciones y devoluciones de anticipos rechazados, aplicaciones de altas pendientes y sobregiros. Al aplicar 100 USD, tanto el anticipo aprobado como la apertura verificada dejan el auxiliar en cero. | aplicacion, devolucion |
| AF-02 · P1 | Al cambiar la equivalencia, el cobro de $116 liquida el auxiliar original. La aprobación rechaza un plan que intenta cargar el nuevo. | cartera |
| AF-03 · P1 | Dos bancos no pueden compartir auxiliar. Con auxiliares separados, $100 y $70 suman $170 en ambos órdenes de aprobación, con saldos previos de $0 y $40. | bancos-agrupados |
| AF-04 · P1 | La apertura de 100 USD conserva la divisa, el tipo de cambio de 18.50 y $1,850. Una cuenta MXN incompatible se rechaza también en el servidor. | bancos |
| AF-05 · P1 | El anticipo y el traspaso cancelados antes del primer envío conservan los cortes de noviembre y diciembre. Solo se crea una pareja de propuestas por baja. Se requieren dos aprobaciones ordenadas. Sin evidencia o con el periodo cerrado el caso queda bloqueado. | baja-sin-acuse, traspaso |
| AF-06 · P1 | La revinculación invalida la propuesta antigua y vuelve a poner la baja en cola sin pedir históricos. La aprobación vencida devuelve `LC_OUTDATED`. | reconexion |
| AF-07 · P2 | Al cambiar la modalidad a aéreo se encolan las fuentes con distribuciones afectadas, incluida la nota de crédito. | embarque |
| AF-08 · P2 | Restaurar el contenido de la póliza vigente después de un rechazo conserva el vínculo. La cantidad de pólizas permanece igual. | cartera |
| AF-09 · P2 | Recepción, vista previa y aprobación coinciden con equivalencia explícita y con RFC único. Dos terceros con RFC genérico y sin equivalencia dejan la apertura bloqueada. | apertura |
| AF-10 · P2 | La excepción de baja usa la fecha de cancelación de diciembre y queda fuera del cierre de noviembre. | cierre |
| AF-11 · P2 | Una cuenta vacía en USD conserva los $58 del resto de bancos. Con 1 USD sin paridad, el total queda pendiente. | banco-vacio |
| AF-12 · P2 | Se lee la segunda página real de historial sin desplazar movimientos. Tras un 503 se vuelve al inicio con cinco pestañas. Cuatro páginas contra una funcionan en ambos sentidos a 390 y 1440 px. | historial |
| AF-13 · P2 | El mismo embarque muestra dos segmentos identificables, utilidades de $80 y $50 y una partida sin asignar. | segmentos |
| AF-14 · P3 | El selector devuelve el REP vigente y excluye el cancelado. El motor rechaza el cancelado aunque se intente revisar directamente. | rep |
| AF-15 · P3 | A 390 px cada tarjeta conserva referencia, segmento y tres importes sin desbordamiento. A 1440 px se verifica la separación de las columnas y el acceso por teclado. | segmentos |
| Empresa independiente | Integración desactivada, tres CFDI conservados, partida manual de $45 por lado, sin propuestas, acuses ni PDF del puente. La navegación a pólizas no invoca la integración. | independiente, independiente-ui |

## Cómo repetir las comprobaciones

Usar dos árboles hermanos, la red interna de Docker y los datos de demostración del [laboratorio](../../scripts/puente/README.md). El primer comando requiere un laboratorio nuevo. Conservar los servicios entre pasos. En un laboratorio ya poblado, repetir solo las suites que permitan reutilizar esos datos. El recorrido de navegador crea dos gastos extranjeros.

```sh
node scripts/puente/local-evidence.mjs --run --direct --out ./evidencia-puente
node scripts/puente/browser/run.mjs --run
node scripts/puente/browser/cutoffs.mjs
node scripts/puente/regresion19/run.mjs
node scripts/puente/regresion17/run.mjs
node scripts/puente/regresion15/run.mjs
node --test scripts/puente/local-evidence.test.mjs
```

El [ejecutor](../../scripts/puente/regresion15/run.mjs) exige PostgreSQL 17 y cron suspendido. Escribe cada resultado en `test-results/puente-regresion15/resultado.json`. Las capturas quedan en `test-results/puente-browser/af15-segmentos-390.png` y `af15-segmentos-1440.png`. El workflow conjunto incluye esta ronda y valida la cobertura de los identificadores antes de aceptar la evidencia.

## Evidencia adicional de esta ejecución

- En un segundo laboratorio local, dos sesiones independientes intentaron consumir simultáneamente los mismos 100 USD. Una aprobación terminó correctamente y la otra recibió `LC_ADVANCE_BALANCE`. Los saldos finales fueron 0 USD y $0. Este ensayo adicional quedó registrado en `test-results/af15/carrera.log`. La prueba automatizada de la matriz repite el consumo en secuencia.
- El laboratorio adicional usó nombres y puertos temporales para conservar el laboratorio principal. La carga de la base de LibreCarga necesitó un reintento. Se retomó por etapas y se comprobaron la actualización desde 485 y 58 migraciones, la instalación limpia, las diez suites SQL en cada recorrido y los accesos privados. Consultar `test-results/af15/base-reintento.log` y `test-results/af15/actualizacion-2.log`. El informe del primer intento conserva el fallo original.
- Las huellas SHA-256 del historial de actualización e instalación limpia coincidieron. LibreCarga sumó 504 migraciones con `04eb396bd44636fae75b7c14f7ec7043d1bee92005b7152c5553144f140468b4`. LibrePaq sumó 81 con `42794cedb91c133e1ce438ab02f56a2eed18103d86fcc619f8dfa95dd494c9a3`.
- Pasaron las rondas de 19 y 17 hallazgos, las pruebas HTTP y de Bóveda con PDF privado, las aprobaciones concurrentes y ocho cortes con cinco métricas. Al 30 de noviembre ambos ERP mostraron CxC $116, CxP $41,567.66, bancos $58, ingresos $100 y costos $41,567.66.
- LibreCarga pasó 2,294 pruebas seleccionadas y 367 de historial y migraciones. LibrePaq pasó 1,477 con `CI=true` y validación XSD local. Pasaron 21 pruebas de Edge, cinco del informe de CI, TypeScript y compilación de ambos clientes y ESLint sobre el alcance modificado de LibreCarga. Las compilaciones avisaron del tamaño de paquetes y de una importación dinámica redundante.

## Alcance y activación

Las pruebas usan datos sintéticos. AF-06 simula las transiciones de conexión de LibreCarga dentro de una transacción y ejecuta en LibrePaq las funciones de revocación y vinculación. AF-12 simula el error y la inversión de las cantidades de páginas. AF-13 y AF-15 inyectan tres filas de rentabilidad y consultan el catálogo local de segmentos. AF-14 simula las respuestas de PostgREST. El recorrido completo utiliza las dos funciones Edge, Auth, Storage y PostgREST locales. Ninguna prueba requiere llamar al SAT, al PAC o a servicios de producción.

En una instalación futura, mantener la cola pausada, instalar primero LibrePaq hasta `20261227000024` y después LibreCarga hasta `0174`, y actualizar las funciones y las interfaces según la [guía de operación](README.md). Separar las equivalencias bancarias compartidas antes de aprobar, asignar un auxiliar cuando el RFC sea ambiguo y revisar las bajas históricas sin evidencia. No se reconstruyen saldos históricos por estimación. La apertura conserva la paridad del registro. Una variación posterior de cierre requiere cotejo y, en su caso, una valuación aprobada por el contador.

Quedan pendientes el CI de los commits de entrega y la autorización de publicación. La integración se mantiene opcional y la contabilidad definitiva sigue sujeta a aprobación humana.
