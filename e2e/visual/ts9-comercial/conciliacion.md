# Evidencia de conciliación de costos

Se comparó la base `e572e435c8` con la candidata que incorpora la indexación de ajustes y la paginación de la versión cotizada. Se verificaron los archivos de cálculo y lectura de la base contra sus objetos Git. [Pasos para repetir](./README.md#conciliación-de-costos-con-las-dos-revisiones).

## Tiempo hasta obtener el resumen

La medición comienza al invocar `obtenerReconciliacion3Columnas` en Chromium y termina al resolver todas las filas y el resumen. Incluye las lecturas de PostgREST por HTTP, la decodificación y el cálculo. Excluye la siembra, la sesión de GoTrue, la compilación y el renderizado de la pantalla. Se invalida la caché interna del embarque antes de cada ejecución. Los bytes son los cuerpos de respuesta del SDK sin cabeceras.

Para 1 001 partidas, se descartó un par de calentamiento y se alternó el orden de ejecución. Las dos revisiones comparan el mismo embarque en cada par.

| Muestra | Base, ms | Candidata, ms |
| --- | ---: | ---: |
| 1 | 221.3 | 230.5 |
| 2 | 231.6 | 216.0 |
| 3 | 214.6 | 214.1 |
| 4 | 222.5 | 210.9 |
| 5 | 258.5 | 211.4 |
| Mediana | 222.5 | 214.1 |

La mediana disminuyó 8.4 ms en el laboratorio. La diferencia es pequeña frente a la variación entre muestras. La candidata necesita una petición adicional cuando la versión contiene más de 1 000 partidas para recuperar la segunda página. Los cuerpos de respuesta ocuparon el mismo número de bytes.

## Límites de los lotes y las páginas

Se comprobaron seis tamaños. Los cinco primeros casos tienen una lectura por revisión y sirven para comprobar límites. Sus tiempos individuales se incluyen en la salida del script. Los tiempos y el número de bytes pueden variar al repetir la prueba.

| Partidas | Solicitudes base | Solicitudes candidata | Bytes base | Bytes candidata |
| ---: | ---: | ---: | ---: | ---: |
| 199 | 9 | 9 | 320 828 | 320 828 |
| 200 | 9 | 9 | 322 439 | 322 439 |
| 201 | 10 | 10 | 333 091 | 333 091 |
| 999 | 13 | 13 | 1 608 820 | 1 608 820 |
| 1 000 | 15 | 15 | 1 612 440 | 1 612 440 |
| 1 001 | 16 | 17 | 1 614 044 | 1 614 044 |

La prueba crea instantáneas sintéticas. Solo durante su carga se omiten los disparadores de aceptación. Las lecturas usan el rol autenticado, RLS, la versión aceptada de la cotización, la vista interna, los costos por embarque, una factura de proveedor y sus partidas. Se alternan MXN y USD a 18 MXN por USD con importes de 100 cotizados, 101 actualizados y 102 facturados en la moneda de cada concepto. Los ajustes están en orden inverso. Ambas revisiones devolvieron las mismas filas y totales con la configuración normal del laboratorio.

## Reproducción del truncamiento

Se aplicó `limit=1000` a la RPC de costos por versión en PostgREST local, manteniendo el resto del recorrido. La base informó 950 000 MXN cotizados y perdió una partida de 100 MXN. La candidata recuperó las 1 001 partidas y el total correcto de 950 100 MXN. Al imponer `limit=127` en una cotización de 201 partidas con otra versión vigente, la candidata recuperó en dos páginas los 190 100 MXN de la versión histórica aceptada.

El límite se aplicó por consulta. Esta prueba no establece el valor configurado en Lovable Cloud. El servicio exige un conteo exacto estable e identificadores únicos para la misma cotización y comprueba la versión cuando está presente. Si falta una página, se repite un identificador, cambia la sesión o se alcanza el máximo de seguridad, se interrumpe el cálculo y la pantalla permite reintentar. Las lecturas sucesivas no forman una transacción única.

## Permisos

Las dos revisiones devolvieron el resumen al administrador de la organización. El cliente y el agente vinculados al embarque no obtuvieron los costos. El administrador de la segunda organización obtuvo cero filas. Se compararon también los errores, las solicitudes y los bytes de los casos restringidos. Los roles externos se verificaron llamando al servicio directamente en Chromium, además de los [recorridos de los portales](./README.md#portales-con-sesiones-reales-del-laboratorio).
