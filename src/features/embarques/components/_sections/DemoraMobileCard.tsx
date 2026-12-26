import { useState } from "react";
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

function FechaDemoraField({
  id, label, ariaLabel, calendarLabel, value, fallback, canEdit, disabled, calendarMin, calendarMax, onChange, onInvalidChange,
}: {
  id: string; label: string; ariaLabel: string; calendarLabel: string; value: string | null; fallback: string | null | undefined;
  canEdit: boolean; disabled?: boolean; calendarMin?: string; calendarMax?: string; onChange: (v: string) => void;
  onInvalidChange: (invalid: boolean) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-label text-muted-foreground">{label}</Label>
      {canEdit ? (
        <DatePickerMx
          id={id} value={value ?? ""} calendarMin={calendarMin} calendarMax={calendarMax} disabled={disabled}
          onChange={onChange} onInvalidChange={onInvalidChange} aria-label={ariaLabel} calendarLabel={calendarLabel} className="w-full"
        />
      ) : (
        <p className="text-body">{formatDate(fallback ?? "")}</p>
      )}
    </div>
  );
}

export function DemoraMobileCard({
  row, canEdit, hasDraft, savingId, valorActual, setDraft, guardar, tiposContenedor,
}: Props) {
  const [descargaInvalida, setDescargaInvalida] = useState(false);
  const [devolucionInvalida, setDevolucionInvalida] = useState(false);
  const hayFechaInvalida = descargaInvalida || devolucionInvalida;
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
        <FechaDemoraField
          id={`demora-descarga-${row.id}`}
          label="Fecha de descarga" value={descarga} fallback={row.fecha_descarga} canEdit={canEdit} disabled={Boolean(savingId)}
          calendarMax={devolucion ?? undefined}
          onChange={(v) => setDraft(row.id, { fecha_descarga: v || null })}
          onInvalidChange={setDescargaInvalida}
          ariaLabel={`Fecha de descarga, contenedor ${labelCont}`}
          calendarLabel={`Abrir calendario de descarga, contenedor ${labelCont}`}
        />
        <FechaDemoraField
          id={`demora-devolucion-${row.id}`}
          label="Fecha de devolución" value={devolucion} fallback={row.fecha_devolucion} canEdit={canEdit} disabled={Boolean(savingId)}
          calendarMin={descarga ?? undefined}
          onChange={(v) => setDraft(row.id, { fecha_devolucion: v || null })}
          onInvalidChange={setDevolucionInvalida}
          ariaLabel={`Fecha de devolución, contenedor ${labelCont}`}
          calendarLabel={`Abrir calendario de devolución, contenedor ${labelCont}`}
        />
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
            disabled={!hasDraft || hayFechaInvalida || Boolean(savingId)}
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
