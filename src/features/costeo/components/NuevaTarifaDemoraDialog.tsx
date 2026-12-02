import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Input } from "@/components/ui/input";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Timer } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import type { DemoraVentaTarifaInput } from "@/features/costeo/services/demorasVenta";
import { rangoLabel } from "@/lib/ui/rangoFechasCopy";
import { agruparTiposParaSelector } from "@/features/catalogos/utils/tiposContenedorCanonico";

type Tipo = { id: string; code?: string | null; name: string };

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  form: DemoraVentaTarifaInput;
  setForm: (f: DemoraVentaTarifaInput) => void;
  tipos: Tipo[];
  isPending: boolean;
  canSubmit: boolean;
  tipoInvalido: boolean;
  vigenciaInvalida: "desde" | "hasta" | null;
  onSubmit: (e: React.FormEvent) => void;
}

export function NuevaTarifaDemoraDialog({
  open, onOpenChange, form, setForm, tipos, isPending, canSubmit, tipoInvalido, vigenciaInvalida, onSubmit,
}: Props) {
  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Timer}
      title="Nueva tarifa de venta"
      description="Define una nueva tarifa de venta por demoras aplicable a los embarques."
      size="lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="dem-venta-form" disabled={isPending || !canSubmit}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="dem-venta-form" noValidate onSubmit={onSubmit} className="space-y-3">
        <div>
          <Label htmlFor="dem-tipo">Tipo de contenedor *</Label>
          <Select
            value={form.tipo_contenedor_id}
            onValueChange={(v) => setForm({ ...form, tipo_contenedor_id: v })}
          >
            <SelectTrigger
              id="dem-tipo"
              aria-required="true"
              aria-invalid={tipoInvalido || undefined}
              aria-describedby={!form.tipo_contenedor_id ? "dem-tipo-hint" : undefined}
              className={tipoInvalido ? "border-destructive" : undefined}
            >
              <SelectValue placeholder="Selecciona…" />
            </SelectTrigger>
            <SelectContent>
              {agruparTiposParaSelector(tipos, form.tipo_contenedor_id).map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.code || t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!form.tipo_contenedor_id && (
            <p id="dem-tipo-hint" className="mt-1 text-label text-muted-foreground">
              Selecciona un tipo de contenedor para habilitar Guardar.
            </p>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="dem-desde">Desde día</Label>
            <Input
              id="dem-desde"
              type="number"
              min={1}
              value={form.desde_dia}
              onChange={(e) => setForm({ ...form, desde_dia: Number(e.target.value) })}
            />
          </div>
          <div>
            <Label htmlFor="dem-hasta">Hasta día (vacío = ∞)</Label>
            <Input
              id="dem-hasta"
              type="number"
              value={form.hasta_dia ?? ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  hasta_dia: e.target.value ? Number(e.target.value) : null,
                })
              }
            />
          </div>
        </div>
        <div>
          <Label htmlFor="dem-monto">Monto por día (USD) *</Label>
          <MoneyInput
            id="dem-monto"
            required
            value={form.monto_por_dia_usd}
            currency="USD"
            onChange={(n: number) => setForm({ ...form, monto_por_dia_usd: n })}
          />
          <p id="dem-monto-hint" className="mt-1 text-label text-muted-foreground">
            Captura la tarifa diaria. $0.00 significa que ese tramo no genera cargo.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="dem-vig-desde">{rangoLabel("Vigencia", "desde")} *</Label>
            <DatePickerMx
              id="dem-vig-desde"
              value={form.vigente_desde}
              calendarMax={form.vigente_hasta ?? undefined}
              onChange={(v) => setForm({ ...form, vigente_desde: v })}
              errorText={vigenciaInvalida === "desde" ? "Captura el inicio de la vigencia." : null}
              className="w-full"
            />
          </div>
          <div>
            <Label htmlFor="dem-vig-hasta">{rangoLabel("Vigencia", "hasta")}</Label>
            <DatePickerMx
              id="dem-vig-hasta"
              value={form.vigente_hasta ?? ""}
              calendarMin={form.vigente_desde || undefined}
              onChange={(v) => setForm({ ...form, vigente_hasta: v || null })}
              errorText={vigenciaInvalida === "hasta" ? "El fin debe ser igual o posterior al inicio de la vigencia." : null}
              className="w-full"
            />
          </div>
        </div>
      </form>
    </FormDialogShell>
  );
}
