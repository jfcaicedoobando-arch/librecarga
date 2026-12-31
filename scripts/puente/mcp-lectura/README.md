# Lecturas del MCP en un entorno desechable

## Alcance del ejecutor

El manifiesto `casos.json` fija 120 identificadores. Las variantes por rol y por protocolo conservan el mismo identificador. Los controles B01 a B10 se ejercitan primero con los lectores existentes. El perfil completo de referencia contiene las 41 herramientas originales, las dos de documentos REP y la propuesta de anticipo. Los nombres y permisos esperados están en `catalogo.fixture.json`. El permiso fiscal se prueba exclusivamente en el perfil fiscal de B. Las decisiones de embarques se prueban por separado y permanecen desactivadas en el laboratorio de lectura.

Los procesos de prueba solo usan usuarios y referencias generados en el laboratorio. Los datos del ERP, la cola, la pausa y los archivos se observan en los dos PostgreSQL. El registro de cambios anota tabla y operación, sin los contenidos de las filas. Solo se excluyen de las diferencias de negocio el uso técnico de una conexión y los contadores de cuota. La configuración de accesos y las decisiones solicitadas expresamente en las pruebas ocurren entre consultas.

## Preparar las copias

Usar árboles Git limpios de LibreCarga y LibrePaq en carpetas hermanas. Omitir los archivos de entorno de ambos árboles mediante checkout disperso. Precargar los paquetes correspondientes a cada archivo de bloqueo, Chromium de Playwright, Deno, Node, Bun y las imágenes fijadas por `node scripts/puente/ci-images.mjs both`. Confirmar el SHA de ambos proyectos. Para reproducir estas variantes en GitHub, ejecutar [puente-contable.yml](../../../.github/workflows/puente-contable.yml) con las dos revisiones completas y activar `validar_lecturas`. Se mantienen la ejecución normal y la programada del puente. GitHub ejecuta en paralelo el puente, REP, fiscal y las instalaciones A y B de lectura en cinco máquinas independientes. El último trabajo compara las actas JSON del mismo intento y publica `acta-mcp-lecturas` con el resultado de R10. Para repetir la comparación tras un fallo hay que repetir la ejecución completa.

El ejecutor requiere Linux, una sesión desechable sin ruta por defecto, loopback encendido y acceso a un motor Docker local dedicado por socket Unix. Los diez servicios de datos se comunican exclusivamente por la red interna del puente. Comprobar también el aislamiento del anfitrión del motor. La ejecución local de referencia usa un motor anidado sin red externa. No montar sesiones, directorios personales, claves ni archivos de datos.

## Ejecución local en orden

En la raíz de LibreCarga, con `LC_SHA` y `LP_SHA` fijados antes de la corrida, usar un identificador nuevo para cada ejecución. La regresión A se describe en [el manual del puente](../README.md). Una vez aprobada, ejecutar en serie los siguientes comandos, en un shell que se detenga ante un error.

```sh
set -euo pipefail
node scripts/puente/mcp-lectura/laboratorio.mjs --perfil rep --id prueba-rep --lc "$LC_SHA" --lp "$LP_SHA" --etapa 00
node scripts/puente/mcp-lectura/laboratorio.mjs --perfil fiscal --id prueba-fiscal --lc "$LC_SHA" --lp "$LP_SHA" --etapa 00
node scripts/puente/mcp-lectura/laboratorio.mjs --perfil lecturas --id prueba-c --lc "$LC_SHA" --lp "$LP_SHA" --etapa 04
```

En local, la etapa 04 invoca las dos instalaciones de C en serie con sufijos `-a` y `-b`. R10 sigue pendiente hasta que se retiren ambos entornos y se comprueben los resultados de los otros 119 casos. Se comparan las dos revisiones, los historiales, las rutas, los resultados y las llamadas de ambos lados. El identificador aleatorio del acuse creado en H3-09, los contadores técnicos de actividad y los tiempos varían. En cada instalación se aplican los límites de rendimiento de forma independiente.

Para reproducir sólo una etapa de C se puede elegir 00, 01, 02 o 03. Se exigen 14, 48, 83 o 119 casos respectivamente. R06 recorre 600 páginas completas por cuenta y mes o por día de emisión. Cada posición se coteja con el ID sintético y el importe en centavos de la divisa prevista. R07 usa cinco sesiones concurrentes con 20 recorridos por sesión y las nueve lecturas. El tiempo se mide desde la petición HTTP hasta recibir el JSON completo, después de esperar la cuota. El percentil 95 se calcula con la observación 95 de las cien muestras ordenadas. En el cotejo se exige una delegación de lectura válida de LibrePaq para cada sesión.

El perfil B ejecuta las cuatro suites REP en serie y dosifica las llamadas según la cuota compartida del usuario de prueba. Usa el emulador fiscal de la [regresión de REP](../rep/README.md). Cada invocación verifica que las bases están vacías y reconstruye los dos historiales antes de crear usuarios. El perfil C recibe la clave pública de un emisor efímero de prueba, verifica firmas OAuth en el servidor real y nunca configura una clave del proveedor fiscal. Las salidas ajenas al laboratorio provocan un fallo.

En equipos compartidos se puede usar `LC_CI_WORKERS=2 bun run ci:local`. Esta opción reduce los procesos de Vitest sin alterar la matriz, las validaciones de cobertura ni los límites de tiempo. En un mismo equipo, los perfiles se ejecutan de uno en uno. Para las mediciones del servicio hay que reservar el equipo sin otras cargas.

En C, cada alta y cada decisión pertenecen a un usuario sintético. Sólo la preparación de fotos históricas usa una transacción de carga con disparadores de réplica. La aplicación y las consultas vuelven al modo normal antes de cada recorrido. Las fichas de origen del ERP usan un POST de lectura. El navegador comprueba empresa, rol, ruta e ID y lo resuelve con `lp_origin_inspection` local. Se cuentan estas consultas aparte y se bloquea todo envío al puente.

## Evaluar los resultados

Revisar `test-results/puente-browser/evidencia/<id>/resumen.json`. La bandera `ok` requiere que el ejecutor termine correctamente y retire los recursos que creó. Si falla la preparación, todos los casos funcionales de esa corrida siguen pendientes. El detalle de C se guarda en `test-results/puente-browser/lecturas/<id>/resultado.json`. Conservar las capturas locales junto al acta. Reportar los casos ausentes o interrumpidos por ID y diferenciar la cobertura de una etapa de la cobertura total.

La compilación del ERP se hace en modo puente y los MCP se ejecutan con Deno en puertos efímeros de loopback. Las llamadas de MCP atraviesan HTTP, el servidor de la función, PostgREST y PostgreSQL. El cliente de pruebas admite el protocolo 2025-11-25 y el 2026-07-28. Las pruebas que controlan latencia deben correr sin compilaciones, tests o análisis concurrentes.
