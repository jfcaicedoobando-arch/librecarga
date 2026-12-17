# Mantenimiento de dependencias

El flujo [Nightly full verification](../../.github/workflows/nightly-full-verification.yml)
conserva una ejecución diaria a las 07:00 UTC. Los lunes incluye el trabajo
**Inventario semanal de dependencias**. Para repetirlo en GitHub, inicia
Nightly y activa **Incluir el inventario de dependencias y la revisión mensual**.
Eso también ejecuta el resto de Nightly. Usa los comandos locales para obtener
solo el informe.

## Revisión semanal

1. Lee el resumen de Actions y descarga el artefacto `dependency-inventory`.
   El JSON se conserva hasta 35 días. Cada fila identifica el proyecto, paquete,
   versión y origen. Los recuentos por categoría usan nombres únicos. Un mismo
   paquete puede estar atrasado como dependencia directa en un proyecto y como
   transitiva en otro.
2. Si el inventario es parcial, revisa `pending` antes de comparar totales.
   Un registro inaccesible, una versión sin fijar o una fuente externa requieren
   comprobación independiente. Los resultados cubren los archivos de bloqueo
   de la aplicación, Remotion y los dos proyectos npm auxiliares, además de las
   referencias explícitas de Edge. No se infiere el árbol transitivo de Deno.
3. Prioriza paquetes descontinuados y actualizaciones directas compatibles.
   En las transitivas, identifica el consumidor y busca una actualización de
   ese paquete antes de imponer versiones en la raíz. Registra en el PR los
   rangos incompatibles y la condición necesaria para retirar una versión anterior.
4. Revisa los PR de [Dependabot](../../.github/dependabot.yml). GitHub Actions,
   Bun de la aplicación y Bun de Remotion tienen calendarios semanales
   independientes. Comprueba que todos los paquetes Remotion permanezcan en la
   misma versión y valida los fotogramas. Para Edge, actualiza los adaptadores
   que comparten un SDK y ejecuta sus contratos sin proveedores reales.

## Revisión mensual

El primer lunes del mes y en una ejecución manual del informe, revisa los saltos
de versión mayor y la tabla de Node, Bun y Deno. La tabla muestra la versión
estable más alta entre las 20 publicaciones recientes de cada proyecto.
Una publicación más nueva puede no ser compatible con la aplicación.
La versión de Bun utilizada al instalar LibrePaq se revisa con su propio proyecto.

Compara manualmente el digest de PostgreSQL con las etiquetas de
[Postgres](https://hub.docker.com/_/postgres/tags) y las imágenes del puente
con [Supabase](https://gallery.ecr.aws/supabase) y
[Node](https://hub.docker.com/_/node/tags). El informe enumera los valores
fijados y no descarga imágenes. Valida un cambio de imagen con el laboratorio
aislado, la instalación limpia y el replay de la base anterior.

## Ejecutar localmente

Desde la raíz con las versiones de Node y Bun del proyecto, las pruebas usan
respuestas simuladas. Las dos órdenes siguientes a las pruebas consultan los
registros públicos y generan información de revisión.

```sh
node --test scripts/ci/dependency-inventory.test.mjs scripts/ci/dependency-maintenance.test.mjs
node scripts/ci/dependency-inventory.mjs --output reports/dependency-inventory.json
node scripts/ci/dependency-maintenance.mjs
```

El CI normal ejecuta las pruebas del informe sin consultar versiones nuevas.
La antigüedad de un paquete es informativa. Los controles de instalación,
compatibilidad, auditoría y regresión siguen siendo obligatorios. Antes de
subir un cambio ejecuta `bun run ci:local`.
