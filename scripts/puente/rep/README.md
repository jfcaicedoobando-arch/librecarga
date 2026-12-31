# Sustitución de REP en el laboratorio del puente

Esta suite inicia dos servidores MCP y la función de sustitución de LibreCarga con Deno, un proveedor fiscal simulado y la aplicación compilada en Chromium. El cliente MCP habla JSON-RPC sobre HTTP. El SDK de Facturapi prepara las solicitudes reales y el adaptador de prueba dirige únicamente el recurso de facturas hacia el simulador local. Deno carece de permiso para conectarse a direcciones externas. Chromium bloquea solicitudes ajenas al origen de la aplicación.

## Preparación

Utiliza un laboratorio Docker **nuevo** con el árbol de LibrePaq como directorio hermano, dependencias instaladas en ambos proyectos, Node, Bun, Deno y Chromium de Playwright. Si Deno no está en el PATH, define `PUENTE_DENO` con la ruta al ejecutable. Precarga las imágenes fijadas por `node scripts/puente/ci-images.mjs both` antes de aislar los servicios. Consulta [el laboratorio del puente](../README.md) para los detalles de red.

Deja `node scripts/puente/local-loopback.mjs` en una terminal dedicada. En otra terminal, desde LibreCarga, ejecuta lo siguiente.

```sh
node scripts/puente/local-services.mjs core
node scripts/puente/local-replay.mjs lc
node scripts/puente/local-replay.mjs lp
node scripts/puente/local-fixtures.mjs lc lp
node scripts/puente/browser/apps.mjs --build lc
bun --no-env-file scripts/puente/rep/bundle.mjs
node scripts/puente/rep/run.mjs
node scripts/puente/rep/run.mjs --cohorte
node scripts/puente/rep/run.mjs --previa
node scripts/puente/rep/run.mjs --remesas
```

En una base recién preparada, `node scripts/puente/rep/run.mjs --fiscal` verifica el flujo completo por MCP con PAC simulado y sin interacción con la web. Activa el permiso en una clave de prueba y verifica el timbrado, la recuperación, el acuse tardío, el rechazo y la idempotencia. El informe se guarda en `test-results/puente-browser/rep/fiscal.json`. Ejecuta las suites en serie. Al empezar cada una y al agotar la reserva, el cliente consulta el consumo del usuario sintético en la base efímera. Sólo espera si la llamada siguiente excedería las 60 unidades de la ventana de un minuto. El acta indica la espera acumulada en `esperaCuotaMs`.

Mantén desactivados los servicios Edge generales y las tareas programadas. Los servidores locales de esta suite viven únicamente durante la ejecución. Para repetir un caso individual usa, por ejemplo, `node scripts/puente/rep/run.mjs perdida:mcp`. Cada ejecución importa casos nuevos con identificadores sintéticos.

## Qué se comprueba

- La semilla prepara un cobro histórico con tasa uno, XML archivado, cuenta bancaria, movimiento y póliza de prueba. Para recrear el estado anterior a las validaciones actuales, la importación desactiva los dos disparadores de alta del pago en una transacción, los restaura y comprueba que ninguno quedó desactivado antes de confirmar. Todas las transiciones posteriores se efectúan por MCP o desde la interfaz.
- El escenario MCP comprueba que dos preparaciones con la misma clave devuelven una solicitud. La interfaz requiere marcar por separado cada autorización con el teclado. Se contrastan el estado MCP, el historial visible, la relación 04, la cancelación 01 y el acuse.
- La cohorte reproduce 16 patrones con importes ficticios y una sola cuenta. Incluye remesas de tres y seis cobros, un abono separado del mismo nominal y una discrepancia de fecha que debe impedir cualquier emisión. Las aplicaciones ya existen al empezar esta prueba.
- `--previa` comprueba el estado anterior al vínculo. Hay 14 bloqueos bancarios (11 con diferencias de IVA), un origen no comprobado y una discrepancia de fecha de factura. Tanto las solicitudes al proveedor simulado como las aplicaciones deben quedar en cero.
- `--remesas` parte de dos depósitos aún sin aplicar y verifica el rechazo de una preparación sin aviso. Documenta y confirma tres partidas en Chromium. Para seis, guarda el aviso, prepara con MCP y pierde la respuesta tras la decisión humana en el ERP de prueba. Recupera el acuse, verifica las aplicaciones y comprueba la recuperación fiscal por ambos caminos. `--medir` permite obtener sólo las seis medidas del formulario, también sobre la compilación anterior. Cada modo utiliza identificadores nuevos.
- La suite compara los datos de cada pago, el movimiento, el saldo, las aplicaciones, las comisiones, la cola pausada y la póliza que devuelve el MCP de LibrePaq. No procesa el envío contable ni certifica una aceptación fiscal real.

En `test-results/puente-browser/rep` quedan `resultado.json`, `cohorte.json` y capturas de datos sintéticos. El marcador `ok` requiere que las aserciones pasen y `salidas` permanezca en cero.

Para reproducir el comportamiento anterior en una base efímera aparte, usa la UI y el replay de LibreCarga `a98917bf7c`, exporta sus funciones en `../legacy/supabase/functions` y ejecuta el empaquetado y la prueba con `--legacy`. El resultado se escribe en `anterior.json`. No se admite degradar una base ya migrada.
