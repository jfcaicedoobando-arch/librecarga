# Comercial y operaciones en local

Desde la raíz de LibreCarga con las dependencias del proyecto y Chromium de Playwright instalados, ejecuta cada bloque por separado.

## Recorridos en Chromium

```sh
node node_modules/vite/bin/vite.js build --config e2e/visual/ts9-comercial/vite.config.ts
node node_modules/@playwright/test/cli.js test -c e2e/visual/ts9-comercial/playwright.config.ts
```

Los siete casos montan componentes, servicios y cálculos de la aplicación en un enrutador de prueba. El cliente de Supabase apunta a 127.0.0.1 en el puerto 8096. Playwright intercepta REST y bloquea salidas externas. Las organizaciones, los perfiles, el tipo de cambio, los catálogos y las respuestas del servidor son sintéticos. El informe queda en `reports/ts9-comercial/results.json`.

- Cliente, proveedor y expediente. Requisitos por crédito y país, y renovación de CSF.
- Broker, agente y costeo. Alta de prospecto, rechazo de datos incompletos, detección de tarifas repetidas y consulta de borrador.
- CRM, cotización, embarques, operaciones, almacenaje y proformas. Folio pendiente, moneda mixta, confirmación, autorización de demora, cambio de periodo e importes en dos divisas.
- Desarrollo, portal, búsqueda y notificaciones. Vista previa del PDF, navegación con teclado y cambios de organización.

Estas pruebas verifican las solicitudes de los servicios y el comportamiento del navegador. La base de datos, los permisos y las transiciones persistidas se prueban por separado.

## Portales con sesiones reales del laboratorio

Prepara los contenedores locales y el proceso de loopback según la [guía del puente](../../../scripts/puente/README.md). Usa el build del [laboratorio de navegador](../../../docs/librepaq/localhost.md). Si aún falta, genéralo una vez con `node scripts/puente/browser/apps.mjs --build lc`.

Ejecuta `node e2e/visual/ts9-comercial/portales.mjs`. El servidor temporal escucha en 127.0.0.1, puerto 58539. Chromium mantiene el origen que figura en el manifiesto local del build. Auth y PostgREST responden desde el gateway del contenedor. El navegador bloquea las conexiones externas. El script reutiliza el build sin modificarlo.

Cada ejecución crea dos organizaciones sintéticas independientes en el laboratorio desechable. Los datos quedan allí hasta reiniciar las bases desde cero. En cada organización el cliente, el broker y el agente ingresan por el formulario en contextos separados. Se valida el enlace directo al portal, la presencia del registro propio y la ausencia del ajeno. Con la misma sesión del navegador se consulta PostgREST sin los filtros de pantalla para comprobar los límites de cada rol.

- El cliente abre el detalle del único embarque vinculado y solo puede consultar su factura.
- El agente ve su propio embarque y el contexto de su organización, sin acceso a facturas.
- El broker obtiene su única empresa por RPC y no accede a embarques ni facturas.

Los datos de control incluyen un embarque y una empresa sin asignación dentro de cada organización. Los seis recorridos son independientes de las pruebas de componentes que simulan las respuestas REST.

## PostgreSQL en Docker

Prepara el [laboratorio local](../../../scripts/puente/README.md) hasta `local-fixtures.mjs lc lp`. Ejecuta los comandos sin otras escrituras simultáneas y con la revisión anterior a cualquier migración del índice evaluado.

```sh
node e2e/visual/ts9-comercial/database.mjs
node e2e/visual/ts9-comercial/planes.mjs
```

El primer comando ejecuta diez suites SQL y sus comprobaciones de permisos. Adapta la siembra de usuarios a GoTrue y el contexto de borrado de Storage a sus políticas. El segundo genera 20 000 filas por tabla y empresa. Omite disparadores solo para la carga inicial. Ejecuta las consultas y los lotes de 100 escrituras con rol autenticado, políticas y disparadores activos. Ambos comandos usan transacciones con `ROLLBACK`.

La comparación de planes alterna el orden con y sin el índice experimental de organización y fecha sobre cotizaciones vigentes. Descarta un par de calentamiento y reporta la mediana de cinco ejecuciones de `EXPLAIN (ANALYZE, BUFFERS, WAL)`. Los dos historiales tienen 730 y 60 días y 10 % de filas en papelera. Los bloques corresponden a la ejecución de duración mediana. El WAL se resume por separado. Los tiempos y el uso de memoria dependen del equipo y del estado del contenedor.

## Comparación de cálculos con Bun

Compila una vez en la revisión base y otra en la candidata, con la misma versión de Bun y dos directorios de salida absolutos distintos. En cada revisión, sustituye `<salida>` por el directorio correspondiente.

```sh
bun build --target=bun --tsconfig-override tsconfig.app.json src/features/costeo/tarifario/importarTarifas.ts src/features/embarques/services/reconciliacion3Columnas.helpers.ts src/features/costeo/tarifario/duplicadosTarifas.ts --outdir <salida>
```

En la candidata ejecuta `bun e2e/visual/ts9-comercial/benchmark.mjs <base> <candidata>`. Se comparan 3 000 renglones contra 4 000 rutas y 1 000 costos con ajustes en orden inverso. Cada par valida igualdad profunda antes de informar la mediana de cinco muestras alternadas. Se mide cálculo en memoria, sin red ni renderizado.

## Conciliación de costos con las dos revisiones

Usa una copia local de la base del PR y las dependencias del proyecto. La prueba requiere Chromium y el laboratorio hasta `local-fixtures.mjs lc lp`. Si la copia de referencia se encuentra en otro directorio, sustituye el primer argumento. Desde la candidata, ejecuta

```sh
node e2e/visual/ts9-comercial/conciliacion.mjs ../reference/LibreCarga --limite-rpc
```

Vite compila ambas versiones en memoria. Chromium ejecuta el servicio de conciliación de cada una contra el mismo gateway local y los mismos seis embarques. Usa credenciales de GoTrue de cuatro identidades. El script siembra una organización independiente con tres identidades nuevas y reutiliza el administrador de la segunda empresa del puente para probar el aislamiento. Los registros quedan en Docker hasta reconstruir el laboratorio.

La prueba verifica importes, filas, clasificación, permisos y número de solicitudes. El argumento `--limite-rpc` añade dos ensayos con límites impuestos a PostgREST por consulta, sin cambiar el servidor. Consulta la [evidencia y sus límites](./conciliacion.md).
