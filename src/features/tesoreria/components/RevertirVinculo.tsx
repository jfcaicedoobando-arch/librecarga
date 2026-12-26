import { useId, useState } from "react";
import { Undo2 } from "lucide-react";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Linea } from "../domain/evidencia";
import { formatoImporteRevision } from "../domain/import/importesRevision";

interface Props {
  vinculo: Linea["vinculos"][number];
  moneda: string;
  referencia: string;
  bloqueado: boolean;
  revertir: (motivo: string) => Promise<boolean> | boolean | void;
}

export function RevertirVinculo({ vinculo, moneda, referencia, bloqueado, revertir }: Props) {
  const id = useId();
  const errorId = `${id}-error`;
  const [abierto, abrir] = useState(false);
  const [motivo, cambiar] = useState("");
  const [enviando, setEnviando] = useState(false);
  const repetido = !!motivo.trim() && motivo.trim() === vinculo.motivo.trim();
  const importe = formatoImporteRevision(vinculo.importe, moneda);
  const confirmar = async () => {
    if (bloqueado || enviando || !motivo.trim() || repetido) return;
    setEnviando(true);
    try {
      const ok = await revertir(motivo.trim());
      if (ok !== false) { cambiar(""); abrir(false); }
    } finally {
      setEnviando(false);
    }
  };
  return (
    <>
      <Button variant="ghost" size="sm" className="min-h-11 text-muted-foreground" disabled={bloqueado}
        onClick={() => { cambiar(""); abrir(true); }}>
        Revertir vínculo
      </Button>
      <FormDialogShell open={abierto} onOpenChange={(o) => { if (!enviando) abrir(o); }}
        isDirty={Boolean(motivo.trim())} busy={enviando}
        title="Revertir vínculo bancario" icon={Undo2}
        description="El importe quedará pendiente de conciliar. Se conservan el pago y el historial."
        footer={<div className="flex flex-wrap justify-end gap-2">
          <FormDialogCancelarBoton onCancelar={() => abrir(false)} disabled={enviando} />
          <Button variant="destructive" loading={enviando} disabled={bloqueado || enviando || !motivo.trim() || repetido}
            onClick={() => void confirmar()}>
            Confirmar reversión
          </Button>
        </div>}>
        <div className="space-y-3 [overflow-wrap:anywhere]">
          <p className="font-medium tabular-nums">{referencia} · {importe}</p>
          <p className="text-body-sm text-muted-foreground">Motivo original · {vinculo.motivo}</p>
          <Label htmlFor={id}>Motivo de la reversión</Label>
          <Textarea id={id} value={motivo} required rows={3} disabled={bloqueado || enviando}
            aria-invalid={repetido || undefined} aria-describedby={repetido ? errorId : undefined}
            onChange={e => cambiar(e.target.value)} />
          {repetido && <p id={errorId} role="alert" className="text-body-sm text-destructive">Explica por qué se revierte el vínculo con un motivo distinto al original.</p>}
        </div>
      </FormDialogShell>
    </>
  );
}
