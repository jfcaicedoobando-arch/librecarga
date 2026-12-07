import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/formatters";
import { resolveTipoContenedorNombre, type TipoContenedorCatalogo } from "@/lib/domain/tipoContenedor";
import {
  EstadoDemoraCell,
  etiquetaContenedor,
  type DraftPatch,
  type EditableRow,
} from "./tabDemorasColumns";

interface Props {
  row: EditableRow;
  canEdit: boolean;
  hasDraft: boolean;
  savingId: string | null;
  valorActual: <K extends keyof DraftPatch>(row: EditableRow, field: K) => DraftPatch[K];
  setDraft: (id: string, patch: DraftPatch) => void;
  guardar: (id: string) => void;
  tiposContenedor: TipoContenedorCatalogo[];
}

function DemoraContenedorTitulo({ label, tipo }: { label: string; tipo: string }) {
  const mostrarTipo = tipo && tipo !== "—";
  return (
    <div className="flex flex-wrap items-baseline">
      <span className="font-mono font-medium text-body">{label}</span>
      {mostrarTipo && <span className="text-body-sm text-muted-foreground">{" · "}{tipo}</span>}
    </div>
  );
}

export function DemoraMobileCard({
  row, canEdit, hasDraft, savingId, valorActual, setDraft, guardar, tiposContenedor,
}: Props) {
  const descarga = (valorActual(row, "fecha_descarga") as string | null) ?? null;
  const devolucion = (valorActual(row, "fecha_devolucion") as string | null) ?? null;
  const diasLibres = (valorActual(row, "dias_libres_override") as number | null) ?? null;
  const isSavingThis = savingId === row.id;
  const labelCont = etiquetaContenedor(row);
  const tipoNombre = resolveTipoContenedorNombre(row.tipo_contenedor, tiposContenedor);

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <DemoraContenedorTitulo label={labelCont} tipo={tipoNombre} />
        <EstadoDemoraCell descarga={descarga} devolucion={devolucion} diasLibres={diasLibres} />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-label text-muted-foreground">Fecha de descarga</Label>
          {canEdit ? (
            <DatePickerMx
              value={descarga ?? ""}
              onChange={(v) => setDraft(row.id, { fecha_descarga: v || null })}
              aria-label={`Fecha de descarga, contenedor ${labelCont}`}
              calendarLabel={`Abrir calendario de descarga, contenedor ${labelCont}`}
              className="w-full"
            />
          ) : (
            <p className="text-body">{formatDate(row.fecha_descarga ?? "")}</p>
          )}
        </div>
        <div className="space-y-1">
          <Label className="text-label text-muted-foreground">Fecha de devolución</Label>
          {canEdit ? (
            <DatePickerMx
              value={devolucion ?? ""}
              onChange={(v) => setDraft(row.id, { fecha_devolucion: v || null })}
              aria-label={`Fecha de devolución, contenedor ${labelCont}`}
              calendarLabel={`Abrir calendario de devolución, contenedor ${labelCont}`}
              className="w-full"
            />
          ) : (
            <p className="text-body">{formatDate(row.fecha_devolucion ?? "")}</p>
          )}
        </div>
      </div>

      <div className="flex items-end justify-between gap-3">
        <div className="space-y-1">
          <Label htmlFor={`demora-dias-libres-${row.id}`} className="text-label text-muted-foreground">Días libres</Label>
          <Input
            id={`demora-dias-libres-${row.id}`}
            aria-label={`Días libres, contenedor ${labelCont}`}
            type="number"
            min={0}
            disabled={!canEdit}
            placeholder="Usa naviera"
            className="h-10 w-36 tabular-nums text-right"
            value={diasLibres ?? ""}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(row.id, { dias_libres_override: raw === "" ? null : Number(raw) });
            }}
          />
        </div>
        {canEdit && (
          <Button
            size="sm"
            variant={hasDraft ? "default" : "ghost"}
            disabled={!hasDraft || Boolean(savingId)}
            loading={isSavingThis}
            onClick={() => guardar(row.id)}
            className="min-h-10"
            aria-label={`Guardar demoras, contenedor ${labelCont}`}
          >
            {!isSavingThis && <Save className="size-3.5 mr-1" />}
            Guardar
          </Button>
        )}
      </div>
    </div>
  );
}
