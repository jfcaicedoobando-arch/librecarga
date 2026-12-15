# Repetición de históricos contables de 2026

## Alcance

La ampliación exige revocar y reconectar la misma organización con autorización del cliente. La fecha puede retroceder. Una apertura aprobada, vinculada o con póliza impide retroceder. Si se pierde el acuse, se debe reintentar con la misma fecha solicitada. Después de reconectar se revisa la cola en pausa.

LibrePaq coteja empresa, UUID y soporte fiscal con las pólizas existentes. Un candidato por folio, RFC, moneda, importe y fecha requiere verificación humana. Las coincidencias bancarias y las contradicciones de cancelación o sustitución se bloquean para revisión. Dos pagos legítimos del mismo importe y fecha pueden requerir aclaración. La comparación usa la información de Bóveda disponible, sin consultar al SAT.

## Dos pruebas complementarias

1. En un laboratorio desechable, seguir scripts/puente/README.md hasta local-integration.mjs --lost-ack --correction inclusive. Ejecutar esta variante por separado del resto de la suite porque cambia el corte. El escenario crea doce devengos sintéticos, uno por mes. Comprueba la reconexión de noviembre a enero, la aprobación concurrente y diez repeticiones sin cambios en cola, propuestas ni asientos.

       node scripts/puente/local-year-retry.mjs

2. Con el mismo PostgreSQL local de LibrePaq ya migrado, entregar por entrada estándar un JSON de prueba previamente anonimizado. No introducir el volcado SQL ni archivos fiscales originales. La transacción termina con ROLLBACK.

       node scripts/puente/local-year-ledger.mjs < libro-anonimizado.json

   La entrada usa tres listas. Los campos de identidad se sustituyen por identificadores consistentes entre listas. Las fechas se expresan en formato AAAA-MM-DD.

   - docs contiene u (UUID), d (fecha), kind (I, E, P), dir (EMITIDO o RECIBIDO), cur, rate, a (total), s (estado SAT), method y p (póliza o null).
   - journals contiene id, u (UUID), d, tipo, f (folio) y s (estado de revisión).
   - lines contiene p (póliza), c (grupo de cuenta de tres dígitos), dr (cargo), cr (abono) y u (UUID o null).

   Se reconstruyen eventos en la entrada SQL del receptor. Se compara en cada repetición el acuse, la cantidad de propuestas y una huella del contenido de todas las pólizas y partidas del ejercicio. Se usan RFC, XML y cuentas de prueba. Esta validación no sustituye una comparación independiente contra el diario operativo original de LibreCarga.

## Resultado local del 14 de diciembre de 2026

Con el respaldo disponible de LibrePaq, 1,429 comprobantes de los doce meses hasta el 11 de diciembre, 1,414 pólizas y 4,647 partidas. Se vincularon 527 ventas, 572 compras, 71 notas de venta, 4 notas de compra y 240 REP. Quedaron pendientes 9 compras y 6 REP sin póliza previa en el respaldo. Diez repeticiones conservaron las huellas y los acuses. El respaldo excluye descargas posteriores. No se contó con respaldo operativo de LibreCarga.

La prueba HTTP independiente dejó 12 pólizas y 24 partidas, con 1,278 MXN en cada lado, después de 24 intentos de aprobación y diez repeticiones. Las cifras de este escenario son sintéticas.
