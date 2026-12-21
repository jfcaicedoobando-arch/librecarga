# Regresión financiera en Chromium

Requiere el laboratorio del puente con ambos servicios locales iniciados, datos sintéticos de `local-fixtures.mjs`, cron desactivado, red interna de Docker y las migraciones de esta rama. Ejecutar en la raíz de LibreCarga con Node, Bun, Playwright y Deno. Si Deno no está en el PATH, indicar la ruta del ejecutable mediante `PUENTE_DENO`.

```sh
node scripts/puente/browser/apps.mjs --build lc
bun run e2e/visual/ts9-finanzas/bundle.mjs
node e2e/visual/ts9-finanzas/fiscal.mjs
node e2e/visual/ts9-finanzas/anticipo.mjs
```

Cada ejecución crea una empresa y un usuario de prueba. Las pruebas conservan los registros en el laboratorio hasta su reinicio. El servidor de Chromium se apaga al finalizar cada prueba. Ejecutar una a la vez en el puerto de la compilación.

## Ventas y cobros

La prueba local cubre los recorridos 08 y 25. Abre la bandeja de proformas listas y selecciona la proforma desde su listado actual. Verifica la emisión, el pago y REP, la antigüedad de cartera, el envío simulado de un recordatorio y la comisión. Aplica una nota de crédito parcial, verifica el saldo y repite el intento. Prueba la sustitución de facturas manuales y de proforma, descarta y recupera borradores y comprueba la bitácora y el vínculo final. Valida el rechazo de cobros al original en sustitución, el bloqueo de sustitución con cobros y el timbrado posterior del REP sin duplicar pagos.

Los handlers Edge se empaquetan desde el código de esta rama. Las pruebas ejecutan Deno con acceso de red limitado a loopback, Auth, PostgREST y Storage locales. Se simulan el PAC, el transporte de correo y la cotización externa. Las pruebas con el sandbox externo de Facturapi se mantienen separadas.

## Compras y tesorería

La prueba parte de un proveedor provisional. Verifica el bloqueo y la aprobación, sube el PDF de una factura extranjera y comprueba sus bytes. Revisa el buzón en Chromium, captura y aprueba mediante la API local. Aplica USD 37.51 a una factura por USD 250 a partir de un anticipo de USD 100. Envía solicitudes concurrentes y simula un acuse perdido antes del reintento en la interfaz. Una segunda empresa no puede consultar ni aplicar el mismo anticipo. El pago final concurrente debe dejar deuda cero, costo de MXN 5,000 al tipo de cambio de 20 y saldo bancario de USD 687.51 desde USD 1,000.
