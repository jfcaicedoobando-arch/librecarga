# Verificación de rendimiento de LibreCarga

Base de comparación `7f6f348769f575d35410380c97a0aca9b35a86e0`. Las seis ramas se pueden revisar por separado. Para comprobar el conjunto se utilizaron las revisiones indicadas en una copia local sin servicios de producción.

| Área | Revisión inicial del ensayo | Qué comprobar |
|---|---|---|
| Tarifas y embarques | `6a5cdccd1d` | Igualdad de tarifas, primer puerto por código o nombre y una lectura del detalle activo tras avanzar. |
| Compilador | `c37c68e2a3` | El alias typescript7 usa 7.1.2. La lectura de configuración sigue usando la API de 6.0.3. |
| Consultas | `42854a7d3d` | Dos consumidores comparten la lectura. Al retirarse el último, el transporte recibe la cancelación. |
| Cotización | `56500c9c6c` | Cambiar el origen en costos no repinta ese paso y al entrar al resumen se muestra el valor actualizado. |
| Portal | `9ddb13ad72` | La primera página muestra hasta 50 registros. La fila adicional indica si hay otra página. |
| Dependencias | `886f842111` | Las versiones Sentry de Edge y las del paquete coinciden. El archivo de bloqueo debe instalarse congelado. |

## Importación reproducible

Con Node 26.13.0, guardar la ruta absoluta del script de este PR en `MEDIR`. Desde la raíz de cada revisión ejecutar el mismo archivo.

```sh
node "$MEDIR"
```

La muestra utiliza 1,000 puertos y 1,000 filas. Cada fila contiene una tarifa de 20 y otra de 40 pies. Se busca origen por código y destino por nombre. Se hace un calentamiento, cinco mediciones y una comparación profunda por iteración fuera del intervalo medido.

| Versión | Mediana local | Tarifas |
|---|---:|---:|
| Base | 408.58 ms | 2,000 |
| Seis ramas combinadas | 10.34 ms | 2,000 |

En ambos casos el SHA-256 del resultado fue `4e6dcf5a4f1f38ef4ac71dec35a20212d8c24ae8954ae1517ef6dcf82d4eb2bd`. La huella permite detectar diferencias de contenido u orden. La duración depende del equipo y de la actividad concurrente. El ensayo cubre el procesamiento en memoria y excluye lectura de Excel, red y persistencia.

## Montaje inicial del portal

En jsdom, con el mismo cliente y facturas emitidas sintéticas en MXN, el montaje del listado pasó de 8,041 elementos con 500 facturas a 843 con las primeras 50 y el botón para cargar más. Se contaron los descendientes de `render(...).container` con `querySelectorAll("*")`. Tras descartar un calentamiento, las medianas de tres montajes fueron 293 y 116 ms respectivamente. Son medidas exploratorias del componente con las consultas simuladas. No incluyen red, diseño ni pintura del navegador. Si el usuario solicita todas las páginas, el número de elementos vuelve a crecer.

## Regresión conjunta

1. Reunir en una copia desechable los cambios de las seis áreas. Comprobar `git status --porcelain` y registrar el SHA de cada ERP. Instalar con `bash scripts/ci/install.sh`.
2. Ejecutar `bun run typecheck:ci` dos veces. Introducir un error de tipos en un archivo temporal de la copia aislada, comprobar que falla, retirar el archivo y repetir. En el ensayo de 7.1.2 se detectó TS2322 y la ejecución limpia volvió a pasar.
3. Abrir una factura con expediente propio y otra que lo herede. En el portal, buscar por número y por ambos expedientes. Confirmar que un embarque eliminado no aporta el expediente. Cambiar de cliente y revisar que no se reutilizan resultados. El filtro de estado usa el saldo y vencimiento de las facturas cargadas. Cargar más páginas para incluir fechas anteriores.
4. Comparar la ficha de embarque antes y después de cambiar el estado. Revisar notas, eventos y costos al entregar. En cotizaciones validar pasos 2–4 con costos manuales, Pricing y monedas mixtas.
5. Ejecutar `bun run ci:local` sobre el conjunto y el laboratorio completo de [integración aislada](../../scripts/puente/README.md) con LibrePaq. Usar instalaciones independientes y datos sintéticos. Verificar también el resumen de instalación limpia, actualización, conciliación y administración.
