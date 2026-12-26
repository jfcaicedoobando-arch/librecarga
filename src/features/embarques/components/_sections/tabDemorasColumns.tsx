/**
 * Columnas para `TabDemoras` — extraídas en v13.182.0 (Wave 2 splits).
 */
import { diffDiasCalendario } from "@/lib/date/dateOnly";
import { formatDate } from "@/lib/formatters";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/shared/Hint";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Button } from "@/components/ui/button";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { AlertTriangle, HelpCircle, Save } from "lucide-react";
import type { EmbarqueContenedor } from "@/features/embarques/types/contenedor";
import { resolveTipoContenedorNombre, type TipoContenedorCatalogo } from "@/lib/domain/tipoContenedor";

export interface DraftPatch {
  fecha_descarga?: string | null;
  fecha_devolucion?: string | null;
  dias_libres_override?: number | null;
}

export type EditableRow = EmbarqueContenedor;

export interface DemorasColumnsDeps {
  canEdit: boolean;
  drafts: Record<string, DraftPatch>;
  savingId: string | null;
  fechasInvalidas?: Record<string, boolean>;
  onFechaInvalidChange?: (id: string, campo: "descarga" | "devolucion", invalida: boolean) => void;
  valorActual: <K extends keyof DraftPatch>(row: EditableRow, field: K) => DraftPatch[K];
  setDraft: (id: string, patch: DraftPatch) => void;
  guardar: (id: string) => void;
  /** VIS-CE-251-05: catálogo para resolver UUIDs de tipo de contenedor. */
  tiposContenedor: TipoContenedorCatalogo[];
}

export function etiquetaContenedor(row: EditableRow): string {
  return row.numero_contenedor || `#${row.orden}`;
}

function calcularDiasPuerto(descarga: string | null, devolucion: string | null): number | null {
  if (!descarga || !devolucion) return null;
  const dias = diffDiasCalendario(descarga, devolucion);
  return Number.isFinite(dias) ? dias : null;
}

export function EstadoDemoraCell({ descarga, devolucion, diasLibres }: {
  descarga: string | null;
  devolucion: string | null;
  diasLibres: number | null;
}) {
  const dias = calcularDiasPuerto(descarga, devolucion);
  if (dias === null) {
    if (descarga && !devolucion) return <Badge variant="warning">En puerto · sin devolución</Badge>;
    return <span className="text-body-sm text-muted-foreground">Usa cronología</span>;
  }
  if (dias < 0) {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangle className="size-3" /> Devolución anterior a descarga
      </Badge>
    );
  }
  const excedidos = diasLibres !== null ? Math.max(0, dias - diasLibres) : null;
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="font-medium tabular-nums text-body">{dias} {dias === 1 ? "día" : "días"}</span>
      {excedidos !== null && excedidos > 0 && (
        <Badge variant="destructive" className="gap-1">
          <AlertTriangle className="size-3" /> +{excedidos} {excedidos === 1 ? "excedido" : "excedidos"}
        </Badge>
      )}
      {excedidos === 0 && <Badge variant="success">Dentro de libres</Badge>}
      {excedidos === null && <span className="text-label text-muted-foreground">Tarifa naviera</span>}
    </div>
  );
}

export function buildDemorasColumns(deps: DemorasColumnsDeps): ColumnDef<EditableRow, unknown>[] {
  const { canEdit, drafts, savingId, fechasInvalidas, onFechaInvalidChange, valorActual, setDraft, guardar, tiposContenedor } = deps;
  return defineColumns<EditableRow>([
    {
      id: "cont",
      header: "Contenedor",
      cell: ({ row }) => {
        const tipo = resolveTipoContenedorNombre(row.original.tipo_contenedor, tiposContenedor);
        return (
          <div className="flex flex-wrap items-baseline">
            <span className="font-mono text-body">{etiquetaContenedor(row.original)}</span>
            {tipo && tipo !== "—" && <span className="text-body-sm text-muted-foreground">{" · "}{tipo}</span>}
          </div>
        );
      },
    },
    {
      id: "f_desc",
      header: "Fecha de descarga",
      cell: ({ row }) => canEdit ? (
        <DatePickerMx
          value={(valorActual(row.original, "fecha_descarga") as string | null) ?? ""}
          max={(valorActual(row.original, "fecha_devolucion") as string | null) ?? undefined}
          calendarMax={(valorActual(row.original, "fecha_devolucion") as string | null) ?? undefined}
          disabled={Boolean(savingId)} onChange={(v) => setDraft(row.original.id, { fecha_descarga: v || null })}
          onInvalidChange={onFechaInvalidChange ? (inv) => onFechaInvalidChange(row.original.id, "descarga", inv) : undefined}
          aria-label={`Fecha de descarga, contenedor ${etiquetaContenedor(row.original)}`}
          calendarLabel={`Abrir calendario de descarga, contenedor ${etiquetaContenedor(row.original)}`}
          className="w-full sm:w-48 md:w-44"
        />
      ) : formatDate(row.original.fecha_descarga ?? ""),
    },
    {
      id: "f_dev",
      header: "Fecha de devolución",
      cell: ({ row }) => canEdit ? (
        <DatePickerMx
          value={(valorActual(row.original, "fecha_devolucion") as string | null) ?? ""}
          min={(valorActual(row.original, "fecha_descarga") as string | null) ?? undefined}
          calendarMin={(valorActual(row.original, "fecha_descarga") as string | null) ?? undefined}
          disabled={Boolean(savingId)} onChange={(v) => setDraft(row.original.id, { fecha_devolucion: v || null })}
          onInvalidChange={onFechaInvalidChange ? (inv) => onFechaInvalidChange(row.original.id, "devolucion", inv) : undefined}
          aria-label={`Fecha de devolución, contenedor ${etiquetaContenedor(row.original)}`}
          calendarLabel={`Abrir calendario de devolución, contenedor ${etiquetaContenedor(row.original)}`}
          className="w-full sm:w-48 md:w-44"
        />
      ) : formatDate(row.original.fecha_devolucion ?? ""),
    },
    {
      id: "dias_libres",
      header: () => (
        <span className="inline-flex items-center justify-end gap-1">
          Días libres
          <Hint label="Vacío = usa los días libres de la naviera. Captura un número para sobrescribir sólo este contenedor.">
            <button type="button" aria-label="Ayuda sobre días libres" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:min-h-6 md:min-w-6">
              <HelpCircle className="size-3.5" aria-hidden />
            </button>
          </Hint>
        </span>
      ),
      meta: { align: "right" },
      cell: ({ row }) => {
        const val = valorActual(row.original, "dias_libres_override") as number | null;
        return (
          <div className="flex flex-col items-end gap-1">
            <Hint label="Vacío = usa los días libres configurados en la naviera. Captura un número para sobrescribir.">
              <Input
                name={`diasLibres-${row.original.id}`} aria-label={`Días libres, contenedor ${etiquetaContenedor(row.original)}`}
                type="number" inputMode="numeric" min={0} disabled={!canEdit} placeholder="Usa naviera"
                className="h-9 w-[124px] tabular-nums text-right placeholder:italic placeholder:text-muted-foreground"
                value={val ?? ""}
                onChange={(e) => setDraft(row.original.id, { dias_libres_override: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </Hint>
            <span className="text-label text-muted-foreground">
              {val !== null ? `Override: ${val} d` : "Tabulador naviera"}
            </span>
          </div>
        );
      },
    },
    {
      id: "estancia",
      header: "Estancia / Alerta",
      cell: ({ row }) => (
        <EstadoDemoraCell
          descarga={(valorActual(row.original, "fecha_descarga") as string | null) ?? null}
          devolucion={(valorActual(row.original, "fecha_devolucion") as string | null) ?? null}
          diasLibres={(valorActual(row.original, "dias_libres_override") as number | null) ?? null}
        />
      ),
    },
    {
      id: "save",
      header: "",
      cell: ({ row }) => {
        const hasDraft = !!drafts[row.original.id];
        const isSavingThis = savingId === row.original.id;
        const fechaInvalida = Boolean(fechasInvalidas?.[row.original.id]);
        return (
          <Button size="sm" variant={hasDraft ? "default" : "ghost"}
            disabled={!hasDraft || Boolean(savingId) || !canEdit || fechaInvalida}
            loading={isSavingThis} onClick={() => guardar(row.original.id)}
            className="min-h-11 md:min-h-9"
            aria-label={`Guardar demoras, contenedor ${etiquetaContenedor(row.original)}`}>
            {!isSavingThis && <Save className="size-3.5 mr-1" />}
            Guardar
          </Button>
        );
      },
    },
  ]);
}
