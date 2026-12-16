# Vitest: shards, workers y mediciones

Configuración de Vitest 5 en GitHub Actions.
Fuente: `ci.yml`, `vitest.config.ts`, `vitest.shared.ts`.

## Configuración vigente

- El CI usa 14 grupos por defecto. La ejecución manual admite 8, 10 o 14 con reparto `balanced` o `native`.
- Los PR miden cobertura de los archivos ejecutables modificados. La comprobación final exige que cada archivo se ejecute una vez, sin omisiones ni reintentos.
- Proyectos node/jsdom con `extends: false` y opciones explícitas.
- `pool: forks`, aislamiento por archivo; límite `MAX_WORKERS=2` en CI.
- Heap de workers: 8192 MB CI, 4096 MB local; no es reserva de RAM.
- Local: mínimo 2, máximo 8 según CPU; override `VITEST_FORKS`.
- Aliases ESM Router y stub PDF centralizados en `aliasVitest()`.
- `clearMocks: false` explícito conserva la semántica de mocks de esta suite.

No deducir “cuatro forks activos” ni RSS multiplicando proyectos por workers:
la concurrencia efectiva se mide. Más runners pueden aumentar el consumo total;
no hay una comparación validada que acredite ahorro o menor latencia sostenida con catorce.

## Reparto por duración

Cada ejecutor calcula el mismo reparto sobre los archivos descubiertos por Vitest. Primero coloca los archivos más costosos en el grupo con menor carga estimada. En empates usa la ruta y el proyecto. Vitest conserva el orden interno de ejecución. El modo local habitual y los comandos sin `CI_TEST_DISTRIBUTION=balanced` mantienen el reparto nativo.

El archivo `scripts/ci/vitest-weights.json` guarda en milisegundos la mediana por entorno y los 100 archivos con mayor exceso sobre su mediana, redondeados a 50 ms. El resto, incluidos los nuevos, recibe la mediana de su entorno. Los pesos no deciden qué se ejecuta. El CI no descarga históricos.

### Cuándo actualizar

Revisar el resumen de tiempos de Vitest si el máximo supera la mediana en más de 15 % en varias ejecuciones. Comparar dos ejecuciones manuales del mismo commit, con el mismo número de grupos y distinta distribución. Considerar también el tiempo del CI completo. La diferencia de velocidad entre ejecutores puede cambiar el resultado.

Para actualizar, descargar los artefactos de al menos tres ejecuciones exitosas y comparables en directorios separados. Ejemplo con las siete de la calibración inicial, mientras estén disponibles en Actions.

```bash
for run in 49506871218 49508441893 49510396852 49515775053 49584829427 49586393631 49586423187; do
  gh run download "$run" --pattern 'vitest-evidence-*' --dir "test-results/calibracion/$run"
done
node scripts/ci/vitest-timings.mjs test-results/calibracion/* > test-results/pesos.json &&
  cp test-results/pesos.json scripts/ci/vitest-weights.json
```

El generador valida cada ejecución completa contra su inventario y suma duración, entorno, preparación, recolección y configuración antes de calcular medianas. Revisar el cambio en un PR. Para una reversión inmediata del reparto, usar `native` como valor de `CI_TEST_DISTRIBUTION` en el paso de Vitest.

## Experimento histórico 5/8

El [procedimiento reproducible](ci-shard-benchmark.md) añade configuración manual,
análisis de metadatos Actions y comprobación de evidencia completa por archivo.
El default cambió de cinco a ocho por solicitud explícita el 2026-10-11,
conservando dos workers. El ensayo de memoria se omitió, no se dio por aprobado.
No se incorporan el piloto de PR232/PR238 ni sondas OS. Siguen sin validar la
comparación de latencia, consumo, estabilidad y presión de 5/8 dentro de los
20 jobs compartidos. La decisión no implica una mejora medida.

## Decisión de catorce y ensayo manual 10/14

El [procedimiento 10/14](ci-shard-benchmark.md#ensayo-de-tiempo-1014-manual-default-intacto)
conserva el mismo SHA/ref y ejecución secuencial. Catorce implica 18 jobs totales
y pico estructural de 16; con presupuesto compartido de 20 y reserva de 2,
quedan como máximo 2 slots externos. El default sube de ocho a catorce por
solicitud explícita del usuario el 2026-10-11, no por validación estadística.
Una pareja no demuestra estabilidad ni mejora sostenida. El analizador conserva
el mínimo de diez muestras por configuración y sus gates; no se rebaja para
justificar esta decisión. Dos CI completos pueden exceder los 20 slots: la
matriz no reserva capacidad global y otros workflows/repositorios pueden
introducir colas. Conservar ese efecto en las mediciones, sin eludir gates.

## Ensayo manual 8/10

El [preflight y procedimiento 8/10](ci-shard-benchmark.md#ensayo-de-tiempo-810-manual-default-intacto)
conserva el mismo SHA/ref y dos workers. CI con diez son 14 jobs totales y un
pico estructural de 12; verificar el presupuesto compartido de 20 antes de
cada dispatch, incluyendo carga externa. Correr ocho y diez secuencialmente,
exigir unión exacta por archivos/casos y comparar tiempo total, shard lento,
checks, espera y runner segundos. No añade sondas OS/RSS ni presume velocidad.
Una pareja sólo es evidencia exploratoria y no autoriza promover el default.

## Medir antes de ajustar

Muestra de tres ejecuciones verdes observadas el 2026-10-10 (duración del
paso, no del job completo):

| Run | ESLint | TypeScript | Build | Shard Vitest más lento |
| --- | ---: | ---: | ---: | ---: |
| 38017661959 | 11 s | 69 s | 34 s | 322 s |
| 38017188393 | 6 s | 63 s | 27 s | 325 s |
| 38014356853 | 8 s | 78 s | 35 s | 303 s |

En 38017661959 los shards tardaron 286/165/322/307/282 s: 1,362 segundos
sumados sólo en Vitest. Son commits distintos, no un benchmark controlado.
El shard lento cambia entre ejecuciones; no justifica todavía un repartidor
personalizado ni aumentar workers. En ese repaso se conservaron cinco shards/dos workers;
la decisión posterior de ocho no transforma estas muestras en un benchmark 5/8.

Mantenimiento de workflows: actionlint ahora se ejecuta dentro del detector de
CI para cambios de `.github`, del detector y del script de lint (también en
ejecución manual/fallback). Se elimina sólo `actionlint.yml`; cualquier error
sigue fallando el detector y el agregador. Los dos harnesses de Pricing conservan
sus workflows porque tienen contratos y preflights propios congelados.
Las modificaciones exclusivamente SQL conocidas evitan lint/build/PDF, pero
mantienen Vitest completo por los tests que inspeccionan SQL. Las fixtures
visuales siguen activándose con cualquier cambio en `src`, sus configuraciones
o dependencias. Main permanece sin protección; no se cambia la versión del ERP.

`scripts/bench-vitest-shards.sh` conserva un ensayo local de 1/2/3 shards.
Consultar parámetros y límites del script antes de usarlo para otro escenario.
La comparación de cinco shards se obtiene del run real de Actions.

Comparar mismo SHA/áreas, cache fría/caliente, duración de cada shard,
wall-clock, instalación, lint y RSS pico. Un sandbox local no predice tiempos
del runner ni una cifra de memoria del proveedor.

## Mediciones históricas

Los registros siguientes son evidencia anterior a este repaso.
No son SLA ni benchmark repetido del stack Vite 8/Vitest 5.
No se ejecutó suite completa ni ensayo de rendimiento durante esta limpieza.



### Primera corrida caliente (caché de ESLint activa)

Commit `9de2325b6a8d276cd84ce8c4d3d19bb80e6f6e51` · CI #4219 · run `35466468012`.

| Corrida | Shards | Total (pared) | Vitest más lento | ESLint (comando) |
| --- | --- | --- | --- | --- |
| CI #4219 · run `35466468012` | 5 | 3 m 26 s | ~2 m 27 s (shard 4/5) | ~7.5 s |
| CI #4217 · run `35464373548` | 5 | 3 m 08 s | 2 m 38 s | 1 m 55 s |
| CI #4213 · run `35462835847` | 3 | 4 m 13 s | 3 m 47 s | — |

Detalle de #4219:

- Gitleaks #2620: success.
- Checks (typecheck/build/gates): success.
- `bun run lint`: ~7.5 s; el job `ESLint` completo duró ~16 s. La caché se
  restauró por `Cache hit for restore-key`, sin `Cache not found`.
- Vitest shards:
  - 1/5: 95.69 s
  - 2/5: 128.60 s
  - 3/5: 129.73 s
  - 4/5: 146.73 s (más lento)
  - 5/5: 144.73 s

Lectura de los datos:

- **La caché aislada de ESLint funciona**: el comando pasó de 1 m 55 s a ~7.5 s
  y el job de ~2 m 41 s a ~16 s. ESLint **ya no es el cuello de botella**.
- El **tiempo total de pared (3 m 26 s) no debe compararse como regresión
  directa** contra los 3 m 08 s de la corrida anterior: la variación entre runners
  de GitHub Actions puede mover varias decenas de segundos. La comparación
  útil sigue siendo contra la corrida de 3 shards (4 m 13 s) y contra el shard
  más lento.
- Se conservan **5 shards** y **`maxWorkers=2`**. No hay evidencia todavía de
  que subir más shards reduzca el tiempo de pared de forma sostenida.
- **Nuevo foco de observación**: los shards 4/5 y 5/5 fueron los más lentos
  (~2 m 27 s), y también el job `checks` acumula typecheck + build + gates. Antes
  de proponer un re-balanceo automático se necesita una segunda corrida
  comparable que confirme esa asimetría.
- La **suma de tiempo de runners de los tests aumentó** (cinco runners con su
  propio checkout + install). Por lo tanto 5 shards es una decisión de
  **latencia vs consumo**, no una mejora gratuita.

### Corridas previas

| Corrida | Shards | Total (pared) | Vitest más lento |
| --- | --- | --- | --- |
| CI #4217 · run `35464373548` | 5 | 3 m 08 s | 2 m 38 s |
| CI #4213 · run `35462835847` | 3 | 4 m 13 s | 3 m 47 s |

Detalle de #4217: ESLint 2 m 41 s, checks 2 m 06 s, shards Vitest 1 m 39 s,
2 m 21 s, 2 m 28 s, 2 m 38 s, 2 m 09 s.

Lectura histórica:

- La mejora de **tiempo de pared fue de 65 s (~26 %)** frente a 3 shards.
- El reparto por archivos fue **331/331/331/330/330 sin solapamiento**, pero el
  **costo por archivo es desigual**: de ahí el rango 1 m 39 s – 2 m 38 s entre
  shards.

Para un ajuste futuro conviene una segunda corrida comparable, con mismo SHA
/ áreas detectadas. No se registran tiempos estimados o simulados como resultados reales.
