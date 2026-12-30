# LibrePaq MCP · 60 casos de contabilidad

Cliente de pruebas para dos instalaciones efímeras del [laboratorio del puente](../README.md). No hay URL de producción, datos de clientes ni credenciales reutilizables en la matriz. Los únicos cambios de LibreCarga están en el laboratorio. El servidor de lectura y las reglas se desarrollan en LibrePaq.

## Preparar las dos instalaciones

Usa Linux, un motor Docker desechable sin salida externa y una copia limpia de cada árbol confirmado en directorios hermanos `LibreCarga` y `LibrePaq`. Excluye los archivos de entorno de las copias antes de introducirlas en el laboratorio. Los ejemplos de configuración no se leen. Utiliza un entorno de proceso limpio, sin credenciales heredadas, cron deshabilitado y puertos exclusivos. No montes el socket de un motor con proyectos de usuarios.

Precarga las imágenes fijadas por `node scripts/puente/ci-images.mjs both`, los paquetes de los dos lockfiles, Chromium de Playwright, Git, Node, Bun y Deno antes de aislar. Instala cada árbol con su versión de Bun fijada. El ejecutor necesita una copia Git con los objetos del commit y del árbol. Comprueba que `git status --porcelain` esté vacío en ambos. Configura `PLAYWRIGHT_BROWSERS_PATH` y `DENO_DIR` si el caché está fuera de las rutas normales.

El cliente y Docker deben carecer de ruta por defecto. Mantén `pc-puente-interno` como red interna exclusiva para los servicios de ambos ERP. El script local comprueba las etiquetas del motor, red, PostgreSQL 17, cron, empresas de prueba y respuestas de ambos gateways. No reutilices servidores, respaldos ni sesiones de clientes. En Docker anidado, las carpetas `edge-lp` y `edge-lc` deben estar disponibles también en el motor interno en la misma ruta absoluta que en el cliente.

Desde LibreCarga, inicia `node scripts/puente/local-loopback.mjs` en otra terminal para la creación inicial. Usa una de estas modalidades por instalación y repite todo en un segundo par de bases vacías.

```sh
set -eu
export TZ=America/Mexico_City
export MCP60_INSTALL=limpia  # en el segundo par usa actualizacion
node scripts/puente/local-services.mjs core lp lc
node scripts/puente/local-replay.mjs lc
if [ "$MCP60_INSTALL" = actualizacion ]; then
  node scripts/puente/local-replay.mjs lp --before-mcp-investigation
else
  node scripts/puente/local-replay.mjs lp
fi
node scripts/puente/local-fixtures.mjs lp lc
bun --no-env-file scripts/puente/bundle-edges.ts
node scripts/puente/local-services.mjs edge
node scripts/puente/browser/apps.mjs --build lc
node scripts/puente/browser/apps.mjs --build lp
bun --no-env-file scripts/puente/rep/bundle.mjs
```

Selecciona la versión de Bun correspondiente antes de compilar cada aplicación y vuelve a la de LibreCarga para empaquetar la prueba. Si se comparte el espacio de red del motor Linux aislado, detén el primer loopback y usa `node scripts/puente/mcp-contabilidad/loopback.mjs` en la terminal auxiliar para reducir el costo de la medición. Sólo escucha en 127.0.0.1 y resuelve los cuatro destinos etiquetados. Reinícialo al reconstruir las bases.

```sh
node scripts/puente/mcp-contabilidad/install.mjs
node scripts/puente/mcp-contabilidad/run.mjs
```

La actualización comprueba la huella de las primeras 242 migraciones de referencia, incluye las migraciones anteriores a `20261230000111` y siembra M0 antes de instalar las cuatro nuevas. Se verifica el expediente G1, el catálogo de 9 y 17 herramientas y el inventario de ambos ERP antes y después. Cada pareja recibe una marca de un solo uso. Al fallar, conserva los resultados y descarta las dos bases del ensayo. No retires las protecciones para continuar una corrida interrumpida.

Una vez obtenidos ambos directorios de evidencia, cópialos a una misma máquina de revisión y ejecuta lo siguiente desde este mismo commit.

```sh
node scripts/puente/mcp-contabilidad/compare.mjs "$DIRECTORIO_LIMPIO" "$DIRECTORIO_ACTUALIZADO"
```

El resultado `aceptacion.json` se guarda en el segundo directorio. La comprobación requiere dos corridas completas y sucesivas de versiones iguales, instalaciones distintas, restauraciones verificadas, 17 capturas o más por corrida y huellas idénticas de las respuestas normalizadas. Se verifican las respuestas de cada llamada, ordenando las llamadas concurrentes para la comparación. Se omiten horas técnicas e identificadores de sesión, se compara la presencia de cursores y se mantienen las versiones del libro, casos, montos y evidencias.

## Qué se ejecuta

| Grupo | Casos | Cobertura |
|---|---:|---|
| A | 8 | Clave y OAuth local firmado, perfiles, revocación, libros, datos restringidos y enlaces. |
| I | 12 | Pólizas, comprobantes, búsqueda, páginas, 783 partidas, 101 coincidencias y detalle de aplicaciones. |
| F | 12 | Balanza, auxiliar, utilidad, comparativos, divisas, borrador, ajustes y cierre. |
| H | 12 | Reglas con escenarios y 20 variantes por regla, incluidos controles legítimos. |
| X | 8 | Preguntas guiadas, ambas aplicaciones y clientes, evidencia, permisos y comparación de cortes. |
| R | 8 | Interrupción, cambio de datos, respuestas parciales, texto ajeno, carga y reversión. |

La [matriz](matrix.json) fija acción y resultado esperado. `control.mjs` y `controls.json` contienen la referencia en centavos y las variantes sintéticas. No se importa el cálculo del producto para generar las respuestas esperadas. La batería comprueba las 240 variantes además de los 60 identificadores. La precisión y detección deben alcanzar 95% por regla, con 10 críticos detectados, cero abstenciones en las variantes evaluables y cero alertas en los controles legítimos.

R07 usa cinco cuentas, 55 estados, 1,561 líneas, 783 partidas históricas y 1,466 eventos de origen. Mide cinco sesiones, calentamiento y al menos 30 observaciones por clase. Los límites del percentil 95 son 2 s por página, 5 s por reporte y 30 s por revisión mensual. Registra el recorrido anual completo por separado.

El cliente habla JSON-RPC por HTTP y abre las aplicaciones compiladas en Chromium. Se simulan el emisor OAuth, los documentos y los guiones de asistente. El cliente usa los módulos de consumo de LibrePaq para rechazar referencias sin respaldo. No llama a un modelo externo, al SAT ni a un PAC. Los ensayos automáticos no miden ahorro de tiempo de operadores ni representan una aprobación fiscal.

## Diagnóstico y evidencia

- En bases independientes de desarrollo, omite `MCP60_INSTALL` y usa por ejemplo `node scripts/puente/mcp-contabilidad/run.mjs I07 F12 H04 R08`. Se acepta un grupo completo, como `H`. Una selección parcial no sirve como aceptación.
- `baseline.mjs` reconstruye el ejercicio E0 con el catálogo anterior desactivando las lecturas nuevas. Úsalo en un par exclusivo y descártalo después de comprobar los controles M0 y M1 y abrir el expediente en Chromium.
- Los resultados van a `test-results/puente-browser/contabilidad/<corrida>`. Conserva `suite.json`, los JSON por caso, las respuestas depuradas `.json.gz`, las imágenes y los registros de los fallos anteriores. No agregues archivos generados al repositorio.
- `observe.sql` instala guardas sólo en el laboratorio. Una secuencia detecta hasta intentos de escritura revertidos. Las semillas y los cambios de control se delimitan por transacción. Se permite actividad técnica de autenticación, cuota y último uso. La evidencia compara filas y huellas de libros, soportes, solicitudes y colas antes y después de cada fase, verifica ambas pausas y restaura la semilla al concluir.
- Para evaluar usabilidad con personas, preparar seis casos equivalentes para dos operadores, alternar el orden manual y asistido y medir tiempo hasta una explicación correcta, errores, casos abiertos y consultas adicionales. Registrar esa revisión por separado.
