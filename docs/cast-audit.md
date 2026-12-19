# Cast Audit — generado 2026-12-19

Auditoría automática de los `as` casts en `src/` y `supabase/functions/`. Generado por
`scripts/audit-casts.ts`. Para regenerar: `bun scripts/audit-casts.ts`.

## Resumen

Total de `as` casts detectados: **5754**

| Categoría | Peso | Cantidad | % |
|-----------|------|----------|---|
| SAFE      | 0 | 1854     | 32.2% |
| LOW       | 1 | 192      | 3.3% |
| MEDIUM    | 2 | 3708   | 64.4% |
| HIGH      | 3 | 0     | 0.0% |
| CRITICAL  | 4 | 0 | 0.0% |

**Lectura clave:** los casts a accionar son los **HIGH + CRITICAL** = 0 (~0.0%). El resto es seguro o aceptable bajo política.

## Definición de categorías

- **SAFE** — `as const`, `as React.*`, `as ReturnType<typeof X>`. No apagan el chequeo.
- **LOW** — `as Json` (wrapper Supabase), `as unknown` aislado. Aceptable con comentario.
- **MEDIUM** — `as Tables<X>` / `as TablesInsert<X>`. Aceptable **solo dentro de `lib/mappers/*`**.
- **HIGH** — `as unknown as X` (doble cast), `as never`, `as X[]` / `as Array<X>` sobre respuesta sin validar. Reemplazar por parser/type guard.
- **CRITICAL** — `as any`, `JSON.parse(...) as X`. Eliminar siempre.

## Top-15 archivos por peso de riesgo

| # | Archivo | Total | Peso | SAFE | LOW | MED | HIGH | CRIT |
|---|---------|------:|-----:|-----:|----:|----:|-----:|-----:|
| 1 | `supabase/functions/_shared/auth_test.ts` | 36 | 72 | 0 | 0 | 36 | 0 | 0 |
| 2 | `supabase/functions/facturapi-descargar/index.ts` | 26 | 50 | 1 | 0 | 25 | 0 | 0 |
| 3 | `src/features/cotizacion/hooks/__tests__/usePaso1SectionStatus.test.tsx` | 14 | 28 | 0 | 0 | 14 | 0 | 0 |
| 4 | `src/features/cxp/services/__tests__/proveedorFacturas.helpers.test.ts` | 15 | 28 | 1 | 0 | 14 | 0 | 0 |
| 5 | `src/features/embarques/domain/mappers/__tests__/embarqueToDb.test.ts` | 15 | 28 | 1 | 0 | 14 | 0 | 0 |
| 6 | `src/features/embarques/hooks/__tests__/useNuevoEmbarqueCotVinculada.test.tsx` | 14 | 28 | 0 | 0 | 14 | 0 | 0 |
| 7 | `src/features/cotizacion/services/paginados.ts` | 16 | 27 | 2 | 1 | 13 | 0 | 0 |
| 8 | `src/features/configuracion/index.ts` | 12 | 24 | 0 | 0 | 12 | 0 | 0 |
| 9 | `src/features/dashboardEjecutivo/domain/financialCoverage/observations.ts` | 12 | 24 | 0 | 0 | 12 | 0 | 0 |
| 10 | `src/generators/cotizacion/__tests__/datosGenerales.test.ts` | 12 | 24 | 0 | 0 | 12 | 0 | 0 |
| 11 | `supabase/functions/facturapi-enviar-email/index.ts` | 12 | 24 | 0 | 0 | 12 | 0 | 0 |
| 12 | `src/features/facturacion/hooks/__tests__/useTimbrarFacturaDialog.test.tsx` | 11 | 22 | 0 | 0 | 11 | 0 | 0 |
| 13 | `src/features/cotizacion/components/costosLocal/__tests__/FilaCostoLocalRow.captura.test.tsx` | 10 | 20 | 0 | 0 | 10 | 0 | 0 |
| 14 | `src/features/cotizacion/components/seccionRuta/__tests__/puertoIdentidadEtapa3.test.ts` | 10 | 20 | 0 | 0 | 10 | 0 | 0 |
| 15 | `src/features/cotizacion/services/__tests__/informativa.test.ts` | 10 | 20 | 0 | 0 | 10 | 0 | 0 |

## Top-30 casts más riesgosos (HIGH + CRITICAL)

_Ningún cast HIGH o CRITICAL detectado._

## Roadmap

Ver [`docs/strict-mode-roadmap.md`](./strict-mode-roadmap.md) (cerrado) para el histórico de cómo se llegó a `strict: true`.
