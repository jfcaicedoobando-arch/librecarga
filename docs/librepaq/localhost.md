# Pruebas de LibreCarga y LibrePaq en localhost

Los resultados iniciales se conservan como referencia. Ver la [última reauditoría](regresion-11.md) y el [registro de Chromium](resultado-navegador-regresion.json).

Las pruebas usan PostgreSQL 17, GoTrue, PostgREST, Storage privado y las funciones de integración en el [laboratorio local](../../scripts/puente/README.md). Los dos ERP se compilan para la prueba y se sirven temporalmente en `lc.localhost:58531` y `lp.localhost:58541`. Playwright abre sesiones independientes en Chromium. La función de permisos de LibrePaq se ejecuta en Deno con acceso de red limitado al equipo local. Cada contexto de navegador bloquea las peticiones a otros orígenes. El portal de demostración público de LibreCarga permanece desactivado.

## Cómo repetir la prueba

1. Instalar las dependencias de ambos proyectos. Disponer de Node, Bun, Chromium de Playwright y Deno. Si Deno no está en el PATH, indicar la ruta del ejecutable en `PUENTE_DENO`.
2. Preparar los contenedores y el proceso de loopback siguiendo la guía del laboratorio. En un entorno nuevo ejecutar `node scripts/puente/local-evidence.mjs --run --direct` desde LibreCarga. El procedimiento y las adaptaciones exclusivas del laboratorio están documentados en esa guía.
3. Ejecutar `node scripts/puente/browser/run.mjs --run`. La opción `--built` reutiliza las aplicaciones compiladas para el mismo laboratorio. Los servidores web temporales se cierran al terminar cada caso.
4. Revisar `test-results/puente-browser/resultado.json`, `propuesta.png` y `conciliacion.png`. Cada ejecución agrega dos documentos y dos pólizas en la base de prueba. Los importes acumulados de este informe corresponden a una ejecución sobre el catálogo inicial.
5. Ejecutar `node scripts/puente/browser/cutoffs.mjs` para cotejar las cinco métricas en ocho fechas y verificar el auxiliar de costos de las compras extranjeras. Esta consulta puede repetirse sin crear facturas.

Las facturas se crean por la API de LibreCarga con un proveedor, un embarque y una categoría de prueba. Un administrador sintético las autoriza y carga el PDF en Storage. La sincronización, vinculación, selección del proveedor, descarga, revisión, aprobación y consulta del cierre se hacen con las pantallas de las aplicaciones. Se verifica el contenido del PDF con SHA-256 y se consulta el diario en PostgreSQL. El laboratorio usa sesiones locales ya autenticadas, simulaciones de SAT y PAC y sincronización manual. No evalúa el inicio de sesión interactivo ni el transcurso de cinco minutos en producción.

## Casos y correcciones

| Caso reproducido | Control de regresión |
| --- | --- |
| Al desactivar desde LibrePaq, LibreCarga recibió el rechazo de la sincronización y mantuvo la etiqueta Activa. | Tras la respuesta, la pantalla relee el estado y ofrece volver a vincular. Un error transitorio con conexión válida conserva las acciones. |
| LibrePaq seguía mostrando el código consumido desde LibreCarga. | Mientras se muestra el código se consulta la conexión cada cinco segundos. Se oculta al confirmar el vínculo. La consulta periódica se detiene al ocultarlo, cerrar la pantalla o caducar el código. |
| Dos facturas de USD 123.45 a 18.50 provocaban una diferencia de un centavo en costos y cuentas por pagar. | La migración 0159 convierte a pesos y redondea cada documento antes de sumar. Dos pólizas de $2,283.83 agregan $4,567.66 al cierre. El caso también se ejecuta en SQL con reversión de la transacción. |
| El auxiliar de costos etiquetaba el identificador interno de la Bóveda como UUID fiscal. | Las facturas con referencia interna de la integración muestran «Documento extranjero sin CFDI». El folio y la póliza siguen visibles. Los CFDI nacionales conservan su UUID. Se comprobó en una prueba de componente y se volvió a abrir la conciliación en Chromium. |
| Falta el PDF del proveedor extranjero. | La propuesta queda bloqueada. Con el PDF adjunto se puede revisar. Sólo la aprobación produce el asiento. Se comprueban dos reintentos por factura y un acuse por póliza. |
| Cambio de cliente dentro de un despacho y acceso directo en vista móvil de 390 píxeles. | El cliente independiente conserva su diario. La bandeja del otro cliente desaparece y el usuario independiente no consulta las tablas de integración. |

## Cierre del 30 de noviembre de 2026

| Concepto en MXN | LibreCarga | LibrePaq | Diferencia |
| --- | ---: | ---: | ---: |
| Cuentas por cobrar | 116.00 | 116.00 | 0.00 |
| Cuentas por pagar | 41,567.66 | 41,567.66 | 0.00 |
| Bancos | 58.00 | 58.00 | 0.00 |
| Ingresos | 100.00 | 100.00 | 0.00 |
| Costos | 41,567.66 | 41,567.66 | 0.00 |

[Resultado por escenario](resultado-navegador.json) · [Matriz general](validacion.md)
