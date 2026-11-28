# Runbook Sentry — Libre Carga

Documento de gobierno para la implementación de Sentry (front + edge functions).
Fuente de la verdad para on-call y para futuras auditorías.

> Revisión de versiones en Git: 2026-10-17. React/Core y bundler: 11.6.0;
> Edge: `npm:@sentry/deno@11.4.0` en `_shared/sentryRuntime.ts` desde
> [PR240](https://github.com/jfcaicedoobando-arch/elogistix/pull/240).
> [PR382](https://github.com/jfcaicedoobando-arch/elogistix/pull/382) retiró
> `@sentry/deno` raíz sin modificar el import Edge. CLI de CI: Deno 2.9.7.
> Describe código/configurable; no certifica
> alertas, destinatarios, retención o crons activos en el dashboard remoto.

## 1. Piezas y dónde viven

| Capa | Archivo | Función |
| --- | --- | --- |
| Init front | `src/lib/observability/sentry/core.ts` | Boot dinámico inmediato; `runtime.ts` comparte readiness |
| Spans SDK 11 | `src/lib/observability/sentry/spanPrivacy.ts` | `beforeSendSpan`, formato streamed |
| Captura única | `src/lib/observability/captureExceptionOnce.ts` | Query/UI/React comparten la identidad del fallo |
| Helpers puros | `src/lib/observability/sentry/helpers.ts` | `sampleByRoute`, `scrubEventPii`, `computePostgrestFingerprint` |
| Drop/env | `src/lib/observability/sentry/dropPredicate.ts` | Filtros de eventos ruidosos |
| User scope | `src/lib/observability/sentry/user.ts` | `syncSentryUser`, `syncSentryActiveOrg` |
| Context ambiental | `src/lib/observability/errorContextStore.ts` | tenant/route hydratados en cada evento |
| Error Boundary | `src/components/shared/ErrorBoundary.tsx` | Captura React + widget de feedback |
| React Query hook | `src/lib/query/queryClient.ts` | `QueryCache.onError` + `MutationCache.onError` |
| Edge wrapper | `supabase/functions/_shared/sentry.ts` | `wrapEdgeHandler`, `withCronMonitor`, `captureEdgeException` |
| Scope Edge | `supabase/functions/_shared/sentryRequestScope.ts` | AsyncLocalStorage para reportes manuales; sin parchear el runtime |

## 2. Variables de entorno

**Front (Vite):**
- `VITE_SENTRY_DSN` — DSN público. Sin él, Sentry NO arranca.
- `VITE_SENTRY_PROFILES_SAMPLE_RATE` (default `0.1`)
- `VITE_SENTRY_REPLAYS_SESSION_RATE` (default `0.02` desde v13.320.1)
- `VITE_SENTRY_REPLAYS_ON_ERROR_RATE` (default `1.0`)
- `VITE_BUILD_HASH` — se envía como `dist`.

**Edge (Deno):**
- `SENTRY_DSN_EDGE` — DSN del proyecto. Sin él, todo el wrapper es no-op.
- `DENO_ENV` / `SUPABASE_ENV` — determina `environment`.
- `SENTRY_RELEASE_EDGE` — commit/build de despliegue; alternativa `DENO_DEPLOYMENT_ID`.
  Sin ambos se etiqueta `release_versioned=false`; no confundirlo con una release verificable.
- `SENTRY_CRON_MONITOR_SLUG` — lista de slugs separados por comas. Por defecto incluye `tc-dof-diario` y `facturapi-reconciliar-cancelaciones`. Una cadena vacía desactiva los check-ins.

**Build:** `SENTRY_AUTH_TOKEN` es secreto de build, nunca `VITE_*`.
Se usa `@sentry/bundler-plugins/vite`; release coincide con runtime.
El build de producción en Lovable incluye Debug IDs y omite los mapas cuando no
recibe un token de build. GitHub Actions puede reconstruir esos mapas en privado
con el plan actual.

### Subida privada de mapas desde GitHub Actions

1. Configura el secreto `SENTRY_AUTH_TOKEN` en Actions con un token de organización
   de Sentry con permiso `org:ci`. El paso de subida utiliza `elogistix/librecarga`.
2. Después de publicar con Lovable, ejecuta **Sentry production source maps** en
   `main` e introduce el SHA completo que publicó Lovable en `published_sha`.
   `verify_only` viene activado y permite validar la reconstrucción sin token.
3. El runner compila mapas ocultos y coteja cada archivo JavaScript generado con
   producción. Sólo admite el comentario final del Debug ID como diferencia.
   El workflow prepara únicamente pares con código fuente y Debug IDs válidos.
   Si la compilación difiere, la subida se detiene.
4. Ejecuta el flujo con `verify_only` desactivado para enviar los pares directo a
   Sentry. Los archivos se quedan en el runner durante la ejecución y la subida
   se hace sin generar artefactos descargables de Actions.
5. Confirma el bundle en **Project Settings → Source Maps → Artifact Bundles**
   y comprueba un evento posterior a la subida cuya traza muestre el archivo y
   la línea originales.

## 3. Envolturas obligatorias

Toda edge function crítica (fiscales, correo, cron, tipo de cambio) DEBE arrancar con:

```ts
import { wrapEdgeHandler } from "../_shared/sentry.ts";
Deno.serve(wrapEdgeHandler("nombre-fn", handler));
```

El test `src/__tests__/architecture/sentry-edge-wrapping.test.ts` bloquea CI si
faltas al contrato. Cuando agregues una función crítica nueva, agrégala al array
`CRITICAL` del test.

Para funciones programadas usa `withCronMonitor(fn, slug, handler, cfg)` con el horario de pg_cron. Los check-ins de los crons autenticados se programan junto con la entrega en segundo plano. Un HTTP de error marca la ejecución como fallida y conserva la respuesta del handler. Verifica destinatarios y primer check-in en Sentry.

## 4. Trazas distribuidas front → edge

- El front adjunta `sentry-trace` + `baggage` a fetches que caen en
  `TRACE_PROPAGATION_TARGETS` (functions de Supabase, librecarga.com).
- `corsHeaders` permite ambos headers (ver `supabase/functions/_shared/cors.ts`).
- `wrapEdgeHandler` crea span/scope de forma síncrona con APIs públicas y
  conserva el scope propio por request en AsyncLocalStorage. Continúa la traza
  y abre `http.server` con fn/request ID/status; también traza requests sin padre.
  El wrapper mantiene `defaultIntegrations: false` y su aislamiento propio:
  no usar `withIsolationScope` alrededor de callbacks asíncronos en este modo.
  No instrumentar `Deno.serve` ni sustituir el proveedor OpenTelemetry de Cloud.
- El frontend envuelve `Routes` con `wrapReactRouterRouting` y re-renderiza
  tras init sin remount de formularios. Los nombres usan patrones de ruta.
- Verificar en Sentry → Performance → una transaction del front debe mostrar
  span hijo con `fn: <edge-function>`.

## 5. Filtrado de ruido y PII

- `IGNORE_ERRORS` bloquea sólo ruido conocido (auth esperada, extensiones, ResizeObserver).
  ChunkLoadError agotado, online Failed to fetch, React queue y 5xx son reportables.
  No filtrar todos los `Non-Error promise rejection`: pueden contener el motivo
  útil de un fallo. El filtro de serialización vacía sigue siendo preciso.
- REST/Edge de Supabase: Query/UI/`reportCaughtError` es el único dueño de
  captura. Reportar explícitamente fallos de operaciones fuera de Query;
  no descartar el `{ error }` inesperado. Query captura después de reintentos.
  Auth/storage y recursos de la app conservan HttpClient 5xx automático.
  Todos mantienen breadcrumbs/tracing; no agregar REST/Edge a
  `HTTP_FAILURE_TARGETS` sin resolver primero la doble captura.
- `DENY_URLS` bloquea extensiones y GTM.
- `scrubEventPii` redacta `email`, `rfc`, `tax_id`, `phone` en `message`,
  `breadcrumbs`, `request.url`.
- `beforeBreadcrumb` recorta bodies de fetch/xhr contra `isSensitiveApiUrl`.
- Replay: `maskAllText`, `maskAllInputs`, `blockAllMedia` (v13.310.0).
- Front y Edge comparten `supabase/functions/_shared/piiScrub.ts` y
  `scrubTelemetryData.ts`: extra/context/cause/query keys/spans, claves camelCase
  y credenciales/PII en texto. Traversal acotado; ciclos y exceso se truncan.
- Edge SDK 11.4.0 usa `traceLifecycle: "static"`: `beforeSendSpan`, adaptado
  con `withStaticSpan`, limpia hijos;
  `beforeSendTransaction` limpia raíz/sampling metadata. Se conservan únicamente
  los IDs de traza/span con formato hexadecimal válido para correlación técnica.
- SQLSTATE 23514/23505/P0001 ni un prefijo LC_ genérico prueban que sea esperado.
  Usar `expected=true` en validaciones comprobadas; `expected=false` fuerza reporte.
- Logout limpia usuario, tenant, rol y organización activa; tags para eventos
  y `setAttributes` para spans SDK 11. No transmitir email como user metadata.

**Regla:** si agregas un campo con PII (RFC, email, teléfono, CURP, dirección),
verifica que `scrubEventPii` lo cubre antes de mergear.

## 6. Fingerprint y agrupación

- `computePostgrestFingerprint` agrupa errores Postgres por `code` + ruta
  normalizada (IDs UUID/numéricos → `:id`). Un `42501` en `/embarques/abc` y
  `/embarques/xyz` cae en el mismo issue.
- Para agrupar manualmente, `Sentry.withScope(s => s.setFingerprint([...]))`
  antes del `captureException`.

## 7. Tags críticos

| Tag | Origen | Uso |
| --- | --- | --- |
| `feature` | `queryClient.ts` | Filtra errores de `react_query` |
| `kind` | `queryClient.ts` | `query` vs `mutation` |
| `auth_status` | `user.ts` | `authenticated` vs `anonymous` |
| `organization_id` / `active_organization_id` | `user.ts` | Multi-tenant blast radius |
| `effective_role` | `user.ts` | Rol resuelto (administrador, contador…) |
| `crashed_route` | `ErrorBoundary` | Ruta que rompió |
| `app_version` | init + boundary | Correlaciona con release |
| `fn` | Edge wrapper | Nombre de la edge function |

## 8. Rotación de DSN

1. Rotar DSN en Sentry → Project Settings → Client Keys.
2. Actualizar `VITE_SENTRY_DSN` (Lovable) y `SENTRY_DSN_EDGE` (secretos edge).
3. Deploy front (release nueva). Los eventos migran automáticamente.
4. Confirmar en Sentry que la nueva release aparece con `sessionOK: true`.

## 9. Checklist al agregar código nuevo

Vitest y benchmarks no envían telemetría al proyecto real: `core.ts` no inicia
el cliente en modo `test` y `vitest.shared.ts` vacía `VITE_SENTRY_DSN` en todos
los forks. Los contratos del SDK usan un DSN ficticio y transporte en memoria;
no se filtran errores de producción para esconder fallos simulados de CI.

- [ ] Edge function crítica → agregar al array `CRITICAL` del test de wrapping.
- [ ] Mutation nueva → si captura errores manualmente, usar `notifyError`
      (que ya rutea a Sentry con contexto), no `captureException` directo.
- [ ] Campo PII nuevo → cubrir en `scrubEventPii` + regex en `piiScrub.ts`.
- [ ] Cron nuevo → `withCronMonitor` con schedule real (no `interval` genérico).
- [ ] Error de dominio esperado → `expected=true` explícito o regla de dominio
      precisa en `expectedTelemetryError.ts`; nunca filtrar una familia SQL entera.

## 10. Referencias internas

- Tests: `src/__tests__/architecture/sentry-*.test.ts` (imports, wrapping,
  fiscal services), `sentry/__tests__/*` (unit).
- Cerrar issues después de verificar la corrección y su despliegue; mantener
  evidencia de versión/ruta, no ocultar eventos para simular cierre.

## 11. Validación operativa pendiente de dashboard/despliegue

Para cerrar la integración básica: confirmar un evento frontend del deploy
actual y uno Edge, sin PII, y que las alertas tengan destinatario operativo.
Un ID retornado por `captureException` no demuestra recepción en Sentry.
El mínimo Deno del SDK 11 es 2.8.3; el CLI local/CI no certifica el runtime
gestionado de Lovable. La existencia de `SENTRY_DSN_EDGE` tampoco certifica ingesta.
No crear un endpoint público de errores para comprobarlo.

Comprobación Edge 2026-10-03: el canal existente `client-error-log` recibió
una única solicitud de diagnóstico sin registros financieros; Sentry recibió
el evento `636c1587c1644de78a03fc2bea371c63`, SDK Deno **11.4.0**, con
request ID `db0f577e-824a-4019-b715-0a985e2ef5f1` y release de deployment.
El contexto remoto identifica **supabase-edge-runtime-1.77.0 (compatible with
Deno v2.1.4)**: la captura funciona en esta prueba, pero queda por debajo del
mínimo oficialmente soportado del SDK 11. No equiparar ingesta comprobada
con compatibilidad general certificada ni cambiar a ciegas el runtime gestionado.
El SDK normaliza el tag `runtime`; verificar Edge por `fn`, request ID y
`sentry.javascript.deno`, no sólo por el tag literal `runtime:deno-edge`.

Decisión histórica posterior a esa prueba: fijar únicamente Edge en
**10.76.0** ([PR117](https://github.com/jfcaicedoobando-arch/elogistix/pull/117)),
conservando entonces frontend/bundler en 11.4.0. Los contratos de SDK 10
aprobados en **2.1.4** y **2.9.7**, con typecheck y sanitizers, corresponden
a esa etapa; no prueban SDK 11 en Deno 2.1.4 ni su despliegue.

Estado posterior en Git: [PR240](https://github.com/jfcaicedoobando-arch/elogistix/pull/240),
fusionado el **2026-10-11** en `cd0bcdd3d2c13fb5c292dc7ae9b1140076c78b5c`,
migró el import efectivo a **11.4.0** con controles de privacidad explícitos.
Registra contratos locales en Deno **2.9.6** y CI en **2.9.7** con transporte
falso; su actualización final autorizó la fusión y dejó pendiente un
despliegue controlado. [PR382](https://github.com/jfcaicedoobando-arch/elogistix/pull/382)
retiró después la dependencia raíz sin alterar el SDK importado por Edge.
Esta revisión documental no repite esas pruebas ni consulta el entorno
desplegado. Confirmar versión de runtime, inicialización del SDK y recepción
remota correspondientes al deploy actual; la ingesta del 2026-10-03 y las
pruebas CLI no acreditan ese estado.

- Confirmar DSN/release/dist del deploy; Debug IDs/maps sólo si existe build token.
- Verificar trace front→edge, tenant/rol del usuario actual y ninguno anterior al logout.
- Probar feedback con texto sintético. Se redacta el texto y se excluyen los adjuntos. El túnel conserva bytes, expone Retry-After y X-Sentry-Rate-Limits y registra `fn`, `outcome`, `status` y `latency_ms` en los logs de Edge. Tiene timeout de 5 s y body máximo de 1 MiB.
- Medir descartes/rate limiting del túnel (60 requests/min/IP); no ampliar cuota
  ni muestreo a ciegas, especialmente en una oficina con IP compartida.
- El contrato Deno usa SDK real y transporte falso: valida aislamiento, privacidad,
  trazas/check-ins; no demuestra que secretos/alertas del servicio remoto estén configurados.

Referencias: [Lovable Build Secrets](https://docs.lovable.dev/features/build-secrets),
[Sentry en Edge](https://supabase.com/docs/guides/functions/examples/sentry-monitoring)
y [compatibilidad SDK 11](https://github.com/getsentry/sentry-javascript/blob/11.4.0/MIGRATION.md).
Replay, profiling, trazas y crons son capacidades existentes/opcionales; su
validación avanzada no exige ampliar la integración básica.
