/**
 * Metas comerciales y riesgo del negocio (mapeo del CRM Hunter):
 * monto meta, compromiso, margen esperado y riesgos/objeciones.
 * Vive aparte de `OportunidadFormFields` para respetar Power of 10 (≤200 líneas).
 */
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OportunidadFormState } from "@/features/crm/hooks";

interface Props {
  form: OportunidadFormState;
  set: <K extends keyof OportunidadFormState>(k: K, v: OportunidadFormState[K]) => void;
  margenBloqueado?: boolean;
}

export default function OportunidadMetasFields({ form, set, margenBloqueado = false }: Props) {
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="op-monto-meta">Valor estimado</Label>
        <MoneyInput
          id="op-monto-meta"
          value={form.monto_meta}
          currency={form.moneda}
          onChange={(n: number) => set("monto_meta", n)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="op-margen-pct">Margen esperado (%)</Label>
        <Input
          id="op-margen-pct"
          type="number"
          min={0}
          max={100}
          step="0.1"
          value={form.margen_pct}
          disabled={margenBloqueado}
          readOnly={margenBloqueado}
          onChange={(e) =>
            set("margen_pct", e.target.value === "" ? "" : Math.max(0, Math.min(100, Number(e.target.value) || 0)))
          }
        />
        {margenBloqueado && (
          <p className="text-caption text-muted-foreground">
            Sólo gerencia comercial o administración puede editar el margen.
          </p>
        )}
      </div>
      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="op-compromiso-nota">Compromiso con el cliente</Label>
        <Textarea
          id="op-compromiso-nota"
          rows={2}
          value={form.compromiso_nota}
          onChange={(e) => set("compromiso_nota", e.target.value)}
          placeholder="Ej. Enviar propuesta FCL Shanghái–Manzanillo antes del cierre de mes"
        />
      </div>
      <div className="sm:col-span-2 space-y-1">
        <Label htmlFor="op-riesgos-objeciones">Riesgos / objeciones</Label>
        <Textarea
          id="op-riesgos-objeciones"
          rows={2}
          value={form.riesgos_objeciones}
          onChange={(e) => set("riesgos_objeciones", e.target.value)}
          placeholder="Ej. compara con otro forwarder, requiere crédito a 30 días"
        />
      </div>
    </>
  );
}
