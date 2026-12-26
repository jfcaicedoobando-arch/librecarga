import { useId, useState } from "react";
import { Undo2 } from "lucide-react";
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
  revertir: (motivo: string) => void;
}

export function RevertirVinculo({ vinculo, moneda, referencia, bloqueado, revertir }: Props) {
  const id = useId();
  const [abierto, abrir] = useState(false);
  const [motivo, cambiar] = useState("");
  const repetido = !!motivo.trim() && motivo.trim() === vinculo.motivo.trim();
  const importe = formatoImporteRevision(vinculo.importe, moneda);
  return (
    <>
      <Button variant="ghost" size="sm" className="min-h-11 text-muted-foreground" disabled={bloqueado}
        onClick={() => { cambiar(""); abrir(true); }}>
        Revertir vínculo
      </Button>
      <FormDialogShell open={abierto} onOpenChange={abrir} title="Revertir vínculo bancario" icon={Undo2}
        description="El importe quedará pendiente de conciliar. Se conservan el pago y el historial."
        footer={<div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => abrir(false)}>Cancelar</Button>
          <Button variant="destructive" disabled={bloqueado || !motivo.trim() || repetido}
            onClick={() => { revertir(motivo.trim()); abrir(false); }}>
            Confirmar reversión
          </Button>
        </div>}>
        <div className="space-y-3 [overflow-wrap:anywhere]">
          <p className="font-medium tabular-nums">{referencia} · {importe}</p>
          <p className="text-body-sm text-muted-foreground">Motivo original · {vinculo.motivo}</p>
          <Label htmlFor={id}>Motivo de la reversión</Label>
          <Textarea id={id} value={motivo} required rows={3} onChange={e => cambiar(e.target.value)} />
          {repetido && <p role="alert">Explica por qué se revierte el vínculo con un motivo distinto al original.</p>}
        </div>
      </FormDialogShell>
    </>
  );
}
