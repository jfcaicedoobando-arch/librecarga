import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { tcEmbarque } from "../../services/tcEmbarque";
import { TipoCambioCotizacionCard } from "../wizard/TipoCambioCotizacionCard";

interface Props { id: string; cerrar: () => void; continuar: () => Promise<void> }

const FORM_ID = "form-capturar-tc-embarque";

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
    <FormDialogShell
      open
      onOpenChange={open => { if (!open && !lock.current) cerrar(); }}
      icon={ArrowLeftRight}
      title="Completa el tipo de cambio para crear el embarque"
      description="Confirma la paridad aplicable a esta cotización aceptada. El valor del DOF de hoy puede diferir del histórico. Se conservarán los importes aprobados."
      size="md"
      busy={busy}
      isDirty={tc !== null}
      formId={FORM_ID}
      onSubmit={(e) => { e.preventDefault(); void guardar(); }}
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={cerrar} disabled={busy} />
          <Button type="submit" form={FORM_ID} disabled={busy || !tc} loading={busy}>
            Guardar y revalidar tarifa
          </Button>
        </>
      }
    >
      <fieldset disabled={busy} className="space-y-3">
        <TipoCambioCotizacionCard value={tc} onChange={setTc} />
      </fieldset>
      {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
    </FormDialogShell>
  );
}
