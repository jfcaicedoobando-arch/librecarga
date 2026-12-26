/**
 * Diálogo de confirmación para marcar varios hallazgos como revisados con una
 * misma "acción tomada". UI sigue el patrón `FormDialogShell`.
 */
import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/shared/Hint";
import { useMarcarRevisadosBulk } from "@/features/auditoria/hooks/useMarcarRevisadosBulk";
import { revisionKey } from "@/features/auditoria/hooks/revisiones/hash";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

interface Props {
  open: boolean;
  hallazgos: HallazgoAuditoria[];
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function MarcarRevisadosBulkDialog({ open, hallazgos, onOpenChange, onSuccess }: Props) {
  const [accion, setAccion] = useState("");
  const [pendientes, setPendientes] = useState<HallazgoAuditoria[] | null>(null);
  const bulk = useMarcarRevisadosBulk();
  const resetBulk = bulk.reset;
  const hallazgosPorConfirmar = pendientes ?? hallazgos;
  const total = hallazgosPorConfirmar.length;
  const trimmed = accion.trim();
  const puedeConfirmar = trimmed.length >= 3 && total > 0 && !bulk.isPending;

  useEffect(() => {
    if (open) {
      setAccion("");
      setPendientes(null);
      resetBulk();
    }
  }, [open, resetBulk]);

  const handleConfirmar = async () => {
    if (!puedeConfirmar) return;
    const res = await bulk.mutateAsync({ hallazgos: hallazgosPorConfirmar, accionTomada: trimmed })
      .catch(() => null);
    if (!res) return;
    if (res.fail === 0) {
      onOpenChange(false);
      onSuccess();
      return;
    }
    const idsFallidos = new Set(res.errores.map(({ id }) => id));
    setPendientes(hallazgosPorConfirmar.filter((h) => idsFallidos.has(revisionKey(h))));
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={bulk.isPending}
      isDirty={Boolean(trimmed) || pendientes !== null}
      icon={CheckCircle2}
      title="Marcar hallazgos como revisados"
      description={`Vas a marcar ${total} hallazgo${total === 1 ? "" : "s"} con la misma acción tomada.`}
      size="2xl"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={bulk.isPending} />
          <Button onClick={handleConfirmar} disabled={!puedeConfirmar} loading={bulk.isPending} className="gap-1">
            {!bulk.isPending && <CheckCircle2 className="h-4 w-4" />}
            {pendientes ? "Reintentar pendientes" : "Confirmar"} ({total})
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        <Label htmlFor="accion-bulk" className="text-body font-medium">
          Acción tomada <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="accion-bulk"
          value={accion}
          onChange={(e) => setAccion(e.target.value)}
          placeholder="Ej. Validado por contabilidad — cierre de mes"
          rows={3}
          disabled={bulk.isPending}
          readOnly={pendientes !== null}
        />
        <p className="text-label text-muted-foreground">
          Esta misma nota se guardará en cada hallazgo seleccionado. Mínimo 3 caracteres.
        </p>
      </div>

      <div className="space-y-2">
        <Label className="text-body font-medium">{pendientes ? "Hallazgos pendientes" : "Hallazgos seleccionados"}</Label>
        <div className="max-h-60 overflow-y-auto overscroll-contain rounded-md border bg-muted/30 divide-y">
          {hallazgosPorConfirmar.map((h) => (
            <div key={revisionKey(h)} className="flex items-start gap-2 px-3 py-2 text-body-sm">
              <Badge variant="outline" className="shrink-0 font-mono tabular-nums font-medium">{h.expediente}</Badge>
              <span className="text-muted-foreground shrink-0">{h.regla}</span>
              <Hint label={h.detalle}><span className="truncate">{h.detalle}</span></Hint>
            </div>
          ))}
        </div>
      </div>

      {bulk.data && bulk.data.fail > 0 && (
        <Alert variant="destructive" className="px-3 py-2 [&>svg]:left-3 [&>svg]:top-2.5 [&>svg~*]:pl-6">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-body-sm text-destructive">
            <p>{bulk.data.ok} revisados · {bulk.data.fail} pendientes</p>
            <ul className="mt-1 list-disc pl-5">
              {bulk.data.errores.map(({ id, expediente, mensaje }) => (
                <li key={id}>{expediente} · {mensaje}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </FormDialogShell>
  );
}
