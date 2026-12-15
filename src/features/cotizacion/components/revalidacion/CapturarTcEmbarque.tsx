import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { tcEmbarque } from "../../services/tcEmbarque";
import { TipoCambioCotizacionCard } from "../wizard/TipoCambioCotizacionCard";

interface Props { id: string; cerrar: () => void; continuar: () => Promise<void> }

export function CapturarTcEmbarque({ id, cerrar, continuar }: Props) {
  const [tc, setTc] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const cache = useQueryClient();
  async function guardar() {
    if (!tc || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await tcEmbarque(id, tc);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el tipo de cambio.");
      setBusy(false);
      lock.current = false;
      return;
    }
    void cache.invalidateQueries({ predicate: q => q.queryKey.includes(id) });
    cerrar();
    await continuar();
  }
  return (
    <Dialog open onOpenChange={open => { if (!open && !lock.current) cerrar(); }}>
      <DialogContent>
        <DialogTitle>Completa el tipo de cambio para crear el embarque</DialogTitle>
        <DialogDescription>Confirma la paridad aplicable a esta cotización aceptada. El valor del DOF de hoy puede diferir del histórico. Se conservarán los importes aprobados.</DialogDescription>
        <fieldset disabled={busy}>
          <TipoCambioCotizacionCard value={tc} onChange={setTc} />
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <Button disabled={busy || !tc} onClick={guardar}>Guardar y revalidar tarifa</Button>
        <Button variant="outline" disabled={busy} onClick={cerrar}>Cancelar</Button>
      </DialogContent>
    </Dialog>
  );
}
