# Guía del Sistema de Diseño — Libre Carga

## 2.0 · Flujos financieros

La [guía de Tesorería y Facturación](finanzas-2.md) define los cuatro patrones, sus estados, tamaños, ejemplos y pruebas. La variante `finance` de `PageContainer` se activa por pantalla y conserva las convenciones globales de tipografía, tema y permisos.

Fuente única de verdad para construir pantallas nuevas sin romper la coherencia
visual del ERP. Si algo no está aquí, **no se inventa**: se agrega a esta guía y
al token correspondiente.

> Revisado contra componentes compartidos el 2026-09-26.
> Las excepciones efectivamente permitidas están en ESLint/pruebas; no son
> autorización para sobrescribir primitivas o estilos en este repaso.

Referencias de archivo:

| Tema | Archivo |
| --- | --- |
| Colores, radios, sombras (variables CSS) | `src/index.css` |
| Escala tipográfica, colores Tailwind, breakpoints | `tailwind.config.ts` |
| Controles de formulario (alto, borde, foco) | `src/components/ui/field.tokens.ts` |
| Densidad y hover de tablas | `src/components/shared/dataTable/tableTokens.ts` |
| Tamaños de modal / sheets | `src/components/ui/dialog.tokens.ts` |
| Colores para gráficas (recharts) | `src/lib/chartTokens.ts` |
| Colores de PDF | `src/pdf/theme/tokens.ts` |

---

## 1. Reglas no negociables

1. **Nunca** hardcodear color: prohibido `text-white`, `bg-black`, `bg-[#1B2B4B]`,
   `hsl(...)` inline. Siempre tokens semánticos (`bg-primary`, `text-muted-foreground`).
2. **Nunca** `style={{ ... }}` estático — usar clases Tailwind (ver
   `docs/adr` y la regla de ESLint correspondiente).
3. Los valores de spacing/tamaño salen de la escala de Tailwind
   (`p-4`, `gap-3`), no de literales arbitrarios (`p-[13px]`).
4. Tablas: siempre `<DataTable />` o `<DetailTable />`; prohibido importar
   `@/components/ui/table` fuera de la allowlist de `eslint.config.js`.
5. Modales tipo formulario: siempre `FormDialogShell` + `FormDialogSection`
   (+ `FormDialogStepper` si es wizard).
6. Todo esto está protegido por pruebas de arquitectura en
   `src/__tests__/architecture/` (`no-raw-color-values`, `no-legacy-color-literals`,
   `no-raw-table`, `table-patterns`, `tables-no-inline-links`, …). Si el CI falla
   ahí, la solución es usar el token, **no** relajar la prueba.

---

## 2. Color

Definidos como HSL en `src/index.css` (bloques `:root` y `.dark`) y expuestos
como colores Tailwind en `tailwind.config.ts`.

### Base semántica

| Token | Uso | Claro |
| --- | --- | --- |
| `background` / `foreground` | Lienzo de la app y texto principal | `210 30% 99%` / `220 40% 12%` |
| `primary` | Marca, botón principal, totales | `216 47% 20%` |
| `accent` | Realce de marca / variante explícita del componente | `221 83% 53%` |
| `muted` / `muted-foreground` | Fondos suaves, texto de apoyo | `210 33% 95%` / `215 18% 42%` |
| `card`, `popover`, `border`, `input`, `ring` | Superficies y bordes | — |
| `destructive` | Errores, eliminación | `0 84% 60%` |
| `success` / `warning` / `info` | Estados de resultado | `142 71% 45%` / `38 92% 50%` / `221 83% 53%` |
| `selection` | Fila resaltada (buscador global, command palette) | — |

### Regla `primary` vs `accent` (RN-10)

Los dos tokens son azules de la marca y se confundían al colorear iconos. Regla
única, obligatoria en revisión de PR:

- **`text-primary` / `bg-primary`** → acción o navegación: botones principales,
  enlaces, tabs activas, totales de una tabla.
- **`text-accent` / `bg-accent`** → iconografía y realces *decorativos* sobre
  una superficie (icon-tile de un modal, icono de una tarjeta, chip informativo).
- No mezclar tonos arbitrariamente. Los componentes compartidos pueden ofrecer
  variante `accent` para CTA; usar su API, no reinterpretar el token por pantalla.
- Icon-tile de `FormDialogShell` conserva `primary/10`; no recolorearlo por separado.

### Escalas de dominio

- `kpi-*` (`info`, `success`, `accent`, `warning`, `secondary`, `danger`, cada una
  con variante `soft`) → tarjetas de KPI del dashboard.
- `state-*` (`llegada`, `en-proceso`, `cerrado`, `arribo`, `aduana`, `eir`,
  `operacion`) → estados operativos de embarques.
- `mode-*` (`aereo`, `multimodal`) → modo de transporte.
- `aging-1..5` → escala de antigüedad de cartera/saldos.

Uso: `bg-state-aduana/10 text-state-aduana`, `bg-kpi-success-soft`.

### Radios y sombras

`--radius: 0.5rem` (`rounded-md`), `--radius-sm: 0.375rem` (`rounded-sm`),
`--radius-lg: 0.75rem` (`rounded-xl`).
Sombras: `shadow-card`, `shadow-raised`, `shadow-overlay`, `shadow-sticky-top`
(barras sticky de wizard/footer móvil).

### Gráficas y PDF

Recharts no entiende clases: usar `CHART.*` y `CHART_SERIES` de
`src/lib/chartTokens.ts`. Los PDFs usan `src/pdf/theme/tokens.ts`.

---

## 3. Tipografía

Fuente única: **Inter** (`font-sans`). `font-emoji` sólo para emoji.
Un escalón por rol — no se mezclan `text-lg`/`text-xl` ad-hoc en encabezados.

| Clase | Rol | Tamaño |
| --- | --- | --- |
| `text-display` | H1, título de página (`PageHeader`, `DetailHeader`) | clamp 22 → 28 px, bold |
| `text-section` | H2, título de bloque (`SectionHeading`) | 16 px / 600 |
| `text-subsection` | H3 anidado dentro de una sección | 14 px / 600 |
| `text-card-title` | Título de tarjeta (`CardTitle`) | 16 px / 600 |
| `text-table-head` | Encabezado de columna | 12 px / 600 |
| `text-body` | Cuerpo por defecto | 14 px |
| `text-body-sm` | Cuerpo denso (celdas, listas compactas) | 13 px |
| `text-label` | Metadatos, chips y notas | 12 px |
| `text-overline` | Etiqueta de agrupación | 12 px mayúsculas |
| `text-2xs` / `text-3xs` | Badges y chips mínimos | 10 px / 9 px |
| `text-kpi` | Cifra grande de KPI | clamp 18 → 24 px |

Reglas:

- Un solo `h1` por pantalla, siempre vía `PageHeader`/`DetailHeader`.
- Prohibido `text-[11px]`, `text-[10px]` y similares: existe un escalón para eso.
- Las micro-etiquetas en mayúsculas (eyebrow, overline de tarjeta) usan
  **únicamente** `text-overline` (`src/index.css`, `@layer components`):
  prohibido recomponerla a mano (`text-label uppercase tracking-…`); la
  composición manual cuenta como deuda en el ratchet de uppercase (O3.5).
- Cifras siempre con `tabular-nums` para que las columnas de dinero se alineen.
- Montos y fechas se formatean con los helpers de `src/lib/formatters` (es-MX,
  DD/MM/YYYY), nunca a mano.

---

## 4. Layout de página

```tsx
<PageContainer>            {/* mx-auto, p-4 sm:p-6, space-y-6, max-w-screen-2xl */}
  <PageHeader title="Embarques" description="…" actions={<Button …/>} />
  {/* contenido */}
</PageContainer>
```

- `width="wide"` (`max-w-[1720px]`) sólo para listados densos: Facturación,
  Cobranza, CxP.
- **Regla O3.14**: todo listado `wide` (denso) declara su estrategia móvil.
  El patrón por defecto es `ResponsiveDataTable` (`src/components/shared/dataTable/ResponsiveDataTable.tsx`).
  Hasta **767 px** renderiza tarjetas mediante `mobileCard(row)`. A partir de **768 px** delega en `DataTable`.
  Aplicado en los listados densos de Facturación (bandejas), CxP y Tesorería.
  Las listas muy largas, como Conciliación de Tesorería, pueden usar `VirtualDataTable`.
  Las tablas fiscales agrupadas, los estados de cuenta, P&L y las matrices editables
  conservan sus agrupaciones, subtotales o controles. Comparten las piezas de `DetailTable` donde aplican.
- `noSpacing` cuando la página maneja su propio ritmo vertical.
- Breakpoint `short:` (`max-height: 800px`) para compactar en laptops de 720p;
  ya está aplicado en `PageContainer` y `PageHeader`.

## 4c. Variantes de `Tabs` (E-8)

`src/components/ui/tabs.tsx` define las variantes vía `cva` en `TabsList` y
`TabsTrigger` (prop `variant`). `default` se mantiene igual para no romper
pantallas existentes; hay dos variantes nuevas con uso documentado:

- **`variant="seccion"`**: pill con fondo (`bg-muted`), para navegar entre
  secciones completas de una pantalla (ej. `/configuracion`: Empresa,
  Facturación, Catálogos, Operaciones, Herramientas).

  ```tsx
  <Tabs value={tab} onValueChange={setTab}>
    <TabsList variant="seccion">
      <TabsTrigger variant="seccion" value="empresa">Empresa</TabsTrigger>
      <TabsTrigger variant="seccion" value="facturacion">Facturación</TabsTrigger>
    </TabsList>
    <TabsContent value="empresa">…</TabsContent>
  </Tabs>
  ```

- **`variant="vista"`**: pill compacto, para alternar la misma información
  entre dos representaciones (ej. Kanban / Tabla en Oportunidades CRM).

  ```tsx
  <Tabs defaultValue="kanban">
    <TabsList variant="vista">
      <TabsTrigger variant="vista" value="kanban">Kanban</TabsTrigger>
      <TabsTrigger variant="vista" value="tabla">Tabla</TabsTrigger>
    </TabsList>
    <TabsContent value="kanban">…</TabsContent>
  </Tabs>
  ```

- **`variant="underline"`** (V-12) sigue disponible para cockpits densos con
  línea inferior en vez de pastilla.

---

---

## 4b. Anatomía de una ficha de detalle

Todas las fichas (Cliente, Proveedor y las que vengan) siguen el mismo orden:

```text
PageContainer
 └─ DetailHeader        título + subtítulo (RFC/Tax ID) + badges + acciones
 └─ KpiStrip            franja de KPIs (KpiCard, iconVariant="chip")
 └─ grid de cards       datos generales / bancarios / crédito
 └─ Tabs
     └─ TabsTrigger     <DetailTabLabel count={n}>Etiqueta</DetailTabLabel>
     └─ TabsContent     className="mt-4"
         └─ DetailTabSection title="…" count={n}   (tabla al ras)
```

Reglas:

- Acciones del encabezado: **una** acción primaria sólida (Editar) y el resto
  dentro del menú "Más acciones" (`MoreHorizontal`).
- Contadores de pestaña siempre con `DetailTabLabel`; `tone="warning"` sólo
  cuando el número representa pendientes por atender.
- Carga: `PageContainer` + `DetailSkeleton`. Nunca un spinner suelto.
- Vacío/error por pestaña: `EmptyState` / `ErrorStateInline`, no texto plano.

---

## 5. Tablas

Dos presets de densidad, sin excepciones (`tableTokens.ts`):

| Preset | Valor interno | Cuándo |
| --- | --- | --- |
| `TABLE_DENSITY.listado` | `comfortable` (filas ~40 px) | Listados de página completa |
| `TABLE_DENSITY.embebida` | `compact` (filas ~32 px) | Tablas dentro de card, tab, diálogo, dashboard, drilldown |

```tsx
<DataTable density={TABLE_DENSITY.listado} columns={columns} data={rows} />
```

- Nunca pasar el literal `density="compact"` (lo bloquea `table-patterns.test.ts`).
- Hover: token único `ROW_HOVER` (`hover:bg-primary/5`); `ROW_HOVER_NONE` para
  filas no interactivas.
- Encabezados con `text-table-head` (lo aplica el propio componente).
- Paginación: **siempre** `PaginationControls` (muestra rango + total,
  "1–20 de 134"). Prohibido reimplementar botones Anterior/Siguiente.
- Estado vacío: componente compartido `EmptyState`.
- Evitar enlaces ad-hoc en celdas; seguir navegación por fila/acciones compartidas
  y verificar un acceso equivalente con teclado.
- Menús de acción en filas: `e.stopPropagation()` para no disparar el click de fila.
- Guía extendida de columnas y sort: `docs/tables.md` y
  `docs/datatable-columndef-guide.md`.

---

## 6. Formularios

Todos los controles comparten tokens de `field.tokens.ts`:

- Alto canónico `FIELD_HEIGHT_CLASS` = `h-11 md:h-10` (44 px táctil en móvil).
- Opciones de desplegables y buscadores usan `TOUCH_OPTION_HEIGHT_CLASS` para
  alcanzar 44 px en móvil y conservar su densidad en escritorio.
  **No** sobreescribir con `h-9`.
- Superficie `FIELD_SURFACE_CLASS`: `border-input`, `rounded-md`, `bg-background`,
  `shadow-sm`.
- Foco: `FIELD_STATE_CLASS` (inputs), `FIELD_STATE_RADIX_CLASS` (SelectTrigger),
  `FIELD_STATE_WITHIN_CLASS` (contenedores con input adentro),
  `FIELD_FOCUS_RING_COMPACT_CLASS` (checkbox, radio, switch).
- Error inline: tokens del control; `FormField` compartido usa
  `text-body-sm text-destructive`, `role="alert"` y vínculo al control.
- Etiquetas: componente `<Label>` sin clases extra (no `text-xs text-muted-foreground`). Para formularios densos usa la variante `size="sm"` (equivale a `text-xs`), nunca `className="text-xs"`.
- Campos: `<FormField>` de `src/components/shared/FormField.tsx` genera el `id` del control y liga el `Label` con `htmlFor` + el error con `aria-describedby`. Pasa `htmlFor` sólo si necesitas un id fijo.
- Fechas: siempre `DatePickerMx`. Selects de Radix nunca con `value=""` (usar
  `"todos"`).

### Modales tipo formulario

```tsx
<FormDialogShell open={open} onOpenChange={…} icon={FilePlus2}
  title="Nueva factura manual" description="…" size="3xl" footer={footer}>
  <FormDialogSection title="Identificación" description="…">
    {/* campos: grid de 2 columnas automático */}
  </FormDialogSection>
  <FormDialogSection flat title="Notas internas">…</FormDialogSection>
</FormDialogShell>
```

- Wizard: `FormDialogShell` recibe `stepper={{ step, totalSteps, labels }}`.
- Guardado por Enter: `formId` + `onSubmit`, footer con submit asociado.
- Cierre: `isDirty` pide confirmar descarte y `busy` impide cerrar durante operación.
- `FormDialogSection` da subtítulo + grid responsivo (1 col móvil / 2 col desktop);
  `flat` cuando el hijo maneja su propio layout; `cols={1}` para bloques angostos.
- Nada de tarjetas con borde o fondos grises dentro del modal: las secciones son planas.
- Tamaños (`dialog.tokens.ts`): `sm` confirmaciones · `md` 1–pocos campos ·
  `lg` formularios cortos · `xl` medianos · `2xl` largos · `3xl` con tabla o
  preview · `4xl` wizards con tabla anidada. Contenido largo: `scrollableDialog`.
- Sheets laterales: `mobileFilterSheet` (filtros móviles), `formSheet` (panel form).

### Capas de UI y filtros

- `components/ui` mantiene tokens y primitivas, incluidos `Hint` y los tamaños de diálogo.
- `components/shared` reúne patrones de presentación cuando dos módulos comparten el mismo comportamiento.
  Cada módulo controla consultas, permisos, validación, montos y transiciones, y expone los componentes
  de negocio que otros módulos necesitan. La prueba `src/__tests__/architecture/ui-layer-boundaries.test.ts`
  exige cero importaciones directas de `ui` a `shared` y de `shared` a `features`.
- La prueba `src/__tests__/architecture/ui-transitive-boundaries.test.ts` sigue las dependencias de
  `shared` a través de hooks, reexportaciones, aliases y cargas dinámicas con ruta literal. Muestra
  la cadena completa del cruce y distingue las dependencias de tipos. Los servicios autorizados de
  sesión, perfil y auditoría de acceso también se recorren para detectar cruces hacia negocio.
- `components/layout/portal` comparte el menú de usuario y las migas. Cada portal decide sus rutas y accesos.
  El portal cliente alterna panel y barra de filtros a **640 px**. Aplica cambios inmediatamente y
  «Listo» cierra el panel. En el ERP «Aplicar» confirma el borrador. Cerrar descarta sus cambios.
- El sitio público reutiliza los tokens y controles que encajan en su layout. Los PDF usan los tokens de su renderizador.

---

## 7. Botones (`src/components/ui/button.tsx`)

Base común: `rounded-md`, `text-sm font-medium`, `transition-colors duration-150`,
`active:scale-[0.98]`, anillo de foco `ring-ring/40` (igual que los campos).

| Variante | Cuándo usarla |
| --- | --- |
| `default` | Acción principal de la pantalla o del modal (una sola por vista) |
| `secondary` | Acción alterna del mismo flujo (p. ej. "Guardar borrador") |
| `outline` | Acciones neutras: Cancelar, filtros, exportar |
| `ghost` | Acciones dentro de tablas, toolbars e íconos |
| `link` | Navegación en línea dentro de texto |
| `accent` | CTA destacado sobre superficies de marca |
| `destructive` | Eliminar / cancelar documentos (siempre con confirmación) |

Tamaños: `default` (h-11 md:h-10), `sm` (h-11 md:h-9, tablas y toolbars), `lg` (h-12 md:h-11, CTA),
`icon` (h-11 w-11 md:h-10 md:w-10, cuadrado, requiere `aria-label`).

Otras reglas:

- Mutaciones en curso: usar la prop `loading` (spinner + disabled automáticos);
  no reimplementar el `Loader2`.
- `asChild` para envolver `<Link>`; en ese caso el spinner no se inyecta.
- Íconos de `lucide-react`, tamaño heredado (`[&_svg]:size-4`), a la izquierda del texto.
- Eliminaciones destructivas: doble confirmación con la palabra `ELIMINAR`
  con el componente/guard correspondiente al flujo; no anidar diálogos
  ni inventar confirmaciones diferentes en cada módulo.

---

## 8. Badges (`src/components/ui/badge.tsx`)

Variantes: `default`, `secondary`, `outline`, `neutral`, `success`, `warning`,
`info`, `destructive`. Tamaños: `default`, `sm`, `xs`.

Semántica acordada: `success` = completado/pagado · `warning` = requiere atención
· `info` = en proceso · `destructive` = cancelado/error · `neutral` = sin estado.
Nunca componer un badge a mano con `bg-*/15 text-*`.

---

## 9. Checklist para una pantalla nueva

- [ ] `PageContainer` + `PageHeader` (un solo `h1`).
- [ ] Encabezados con `text-section` / `text-subsection` vía `SectionHeading`.
- [ ] Listados con `DataTable` + `TABLE_DENSITY.listado` + `PaginationControls` + `EmptyState`.
- [ ] Formularios con tokens de campo, `Label` estándar y `DatePickerMx`.
- [ ] Modales con `FormDialogShell` / `FormDialogSection` y `size` adecuado.
- [ ] Una sola acción `default`; el resto `outline` / `ghost`.
- [ ] Cero colores, px o `style` literales; textos en español mexicano.
- [ ] Verificado a 1280×720 y 691×763, claro/oscuro, sidebar y teclado.
- [ ] `bun run lint` y las pruebas de arquitectura en verde.

---

## 10. Portales y pantallas auth/legal

`PortalWelcomeCard`, `PortalSinCliente`, `NotFound`, `SinAcceso` y
`LegalShell` **no** tienen una escala tipográfica propia: reutilizan los
mismos tokens del punto 3 (`text-display`, `text-section`, `text-body`,
`text-label`, `text-overline`, `text-kpi`). No existe `text-page`; es un
alias que no está declarado — usa `text-display` para el H1 (título de
bienvenida del portal, título de "Página no encontrada"/"Sin acceso",
título de página legal). Para micro-copy en mayúsculas (eyebrow de
`LegalShell`) usa `text-overline`: sí está declarada en `src/index.css`
(`@layer components`) y es la clase canónica de O3.5 para ese rol.

| Pantalla | Antes (ad-hoc) | Ahora |
| --- | --- | --- |
| `NotFound` | `text-5xl font-bold` (código "404") + `text-lg font-semibold` (mensaje) | `text-kpi` (código, cifra secundaria) + `text-display` (H1) |
| `SinAcceso` | `text-2xl font-bold tracking-tight` | `text-display` |
| `LegalShell` | `text-4xl font-bold tracking-tight` (título) + `text-xs` (eyebrow) | `text-display` (título) + `text-overline` (eyebrow) |
| `PortalWelcomeCard` | `text-xl font-bold tracking-tight` | `text-display` |
| `PortalSinCliente` | `text-lg font-semibold` | `text-section` |

No se declara una escala "portal" separada: mantener un único contrato
tipográfico evita que las pantallas de borde (404, sin acceso, legal,
portal) se vean diseñadas por otro equipo.
