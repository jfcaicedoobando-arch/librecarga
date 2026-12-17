# Libre Carga / eLogistix

ERP para agencias de carga: CRM, costeo y rutas, cotizaciones, embarques,
compras, facturación, cobranza, tesorería, comisiones y reportes. Incluye
portales de cliente y agente con acceso por rol y organización.

Aplicación: [librecarga.com](https://librecarga.com/).
La versión del producto procede de `src/constants/appVersion.ts`, no del paquete npm.

## Documentación

El [índice de documentación](docs/README.md) distingue guías, reportes e historial.

- [Arquitectura](ARCHITECTURE.md) y [contribución](CONTRIBUTING.md).
- [Sistema de diseño](docs/design-system.md) y [tablas](docs/tables.md).
- [CI vigente](docs/ops/ci.md).
- [Facturación](docs/flujo-facturacion.md) y [FacturAPI](docs/facturapi-go-live.md).
- [Operaciones/recuperación](docs/operations.md).
- [Historial de cambios](CHANGELOG.md).

## Stack revisado el 2026-09-26

Las restricciones declaradas están en `package.json`; `bun.lock` fija la resolución
instalada. No significa que sean las últimas versiones de cada proveedor.

| Capa | Implementación |
| --- | --- |
| Interfaz | React 19, TypeScript 7 estricto |
| Desarrollo/build | Vite 8, React SWC, Terser |
| Navegación | React Router 8 declarativo (`BrowserRouter`), adaptador nuqs v8 |
| UI | Tailwind CSS 4, Radix/shadcn adaptados, Lucide |
| Formularios | React Hook Form 7, resolvers 7, Zod 4 |
| Datos/tablas | TanStack Query 5, Table 9 y Virtual 3, Supabase |
| Pruebas | Vitest 5, Testing Library, Playwright |
| Backend | PostgreSQL, Supabase Edge Functions / Deno |
| CFDI | SDK FacturAPI 6 exclusivamente en backend |
| PDF | `@react-pdf/renderer` |

## Desarrollo

Para reproducir instalaciones y CI, usar Node **26.13.0 LTS** y Bun **1.4.4**,
fijados en `engines`, `packageManager`, `.nvmrc`, `.node-version` y `.bun-version`.
`@types/node` queda fijado en **26.6.6**. Comprobar `node --version` y
`bun --version` antes de instalar; no generar `package-lock.json` en esta raíz.
Ver [alcance de runtimes y locks](docs/ci/runtime-reproducibility-20261028.md).

```bash
bun install --frozen-lockfile
bun run dev
```

Servidor: `http://localhost:8080`. Configurar variables públicas de Supabase
sin subir secretos. Localhost puede apuntar a datos remotos: no equivale a staging.

Usa `bun run typecheck` para ejecutar TypeScript 7 mediante el alias `typescript7`.
ESLint y las herramientas que leen configuraciones con la API de JavaScript
todavía usan `typescript` 6. Actualiza esa dependencia cuando sus consumidores
admitan la nueva API. El comando `tsc` a secas puede resolver otra versión.

| Comando | Uso |
| --- | --- |
| `bun run typecheck` | TypeScript (`tsc -b`) |
| `bun run lint` | ESLint con caché |
| `bun run lint:unused` | Knip, comprobación bloqueante en CI |
| `bun run test -- <archivo>` | Regresión Vitest focal |
| `bun run test:watch` | Desarrollo de pruebas |
| `bun run test:ci` | Suite normal sin coverage; admite filtros y `--shard=i/N` |
| `bun run test:perf` | Benchmarks separados |
| `bun run ci:doctor` | Verifica herramientas, referencias y dependencias |
| `bun run ci:fast` | Diagnóstico durante la edición |
| `bun run ci:local` | Validación completa por área antes de cada push. Ver [preparación](CONTRIBUTING.md) |
| `bun run test:coverage:merge` | Une blobs ya generados en `.vitest/blob`; no ejecuta la suite desde cero |
| `bun run build` | Producción |
| `bun run build:low-mem` | Build sin sourcemaps |
| `bun run audit:report` | Informe generado en `reports/` |

La suite completa de CI/RLS corre en GitHub Actions. Local/Lovable:
comprobaciones proporcionales, no repetir todas las suites tras cada commit.

## Organización

```text
src/
  features/          UI, hooks, services, domain, tipos y queryKeys por dominio
  routes/            declaración de rutas y guards
  features/.../routes/ pantallas de cada dominio
  components/shared/ patrones UI transversales
  components/ui/     primitivas y controles adaptados
  lib/               acceso, query, errores, observabilidad, dominio compartido
  integrations/      cliente Supabase y tipos generados
  pdf/ y generators/ documentos y preparación de datos
supabase/
  functions/         casos de uso e integraciones del servidor
  migrations/        historial SQL aplicado, inmutable
  schema/            espejos SQL revisables y baseline
  tests/             guards y suites DB
docs/                guías y registros históricos identificados
e2e/                 Playwright, incluidos escenarios mutadores
```

## CI y publicación

CI principal: detector, ESLint, comprobaciones, **14 shards Vitest** y
agregador. No ejecuta coverage en cada PR. RLS se activa por rutas DB;
E2E y smoke post-deploy son manuales. Detalles en [CI](docs/ops/ci.md).

Merge en Git no demuestra que la web esté actualizada. Publicar frontend en
Lovable mediante interfaz o integración autorizada y comprobar la web pública.
Migraciones y funciones requieren verificación de despliegue independiente.

Docs-only no necesita bump de versión, changelog del producto ni publicación.
