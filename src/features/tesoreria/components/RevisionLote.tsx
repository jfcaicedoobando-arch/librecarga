import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { usePilotoBancario } from "@/hooks/shared/usePilotoBancario";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { useAuth } from "@/lib/contexts/AuthContext";
import { revisaBanco } from "@/lib/conciliacion2027";
import { formatCurrency } from "@/lib/formatters";
import { useRevisionLote } from "../hooks/useRevisionLote";
import type { DatosLote } from "../services/revisionLote";
import { ResumenLote } from "./ResumenLote";
import type { DestinoLote } from "../domain/enlaceLote";

type Props = { lote: string; soloConsulta?: boolean; enlace?: DestinoLote | null };
export function RevisionLote({ lote, soloConsulta = false, enlace }: Props) {
  const { role } = usePermissions();
  const { user } = useAuth();
  const { organizationId } = useOrgFilter();
  const piloto = usePilotoBancario();
  if (!user || !organizationId || !revisaBanco(role) || piloto !== true) return null;
  const scope = [organizationId, user.id, role, lote].join("/");
  return <Panel key={scope} scope={scope} lote={lote} soloConsulta={soloConsulta} enlace={enlace} />;
}

function Panel({ scope, lote, soloConsulta, enlace }: Props & { scope: string }) {
  const { q, confirmar } = useRevisionLote(scope, lote);
  const vista = q.data;
  if (q.isError || confirmar.isError) return (
    <div role="alert" className="space-y-2">
      <p>No se pudo verificar la corrección. Comprueba el auxiliar antes de volver a intentarlo.</p>
      <Button variant="outline" disabled={q.isFetching} onClick={() => { confirmar.reset(); void q.refetch(); }}>Actualizar lote</Button>
    </div>
  );
  if (!vista) return <p role="status">Comparando el lote con el auxiliar…</p>;
  if (enlace && (vista.cuenta !== enlace.cuenta || vista.movimiento !== enlace.movimiento || vista.fecha !== enlace.fecha)) {
    return <p role="alert">El lote dejó de coincidir con el auxiliar de la cuenta.</p>;
  }
  return (
    <section aria-label="Corrección del lote" className="lc-section space-y-3">
      {confirmar.data && <p role="status">Corrección registrada en bitácora · {formatCurrency(confirmar.data.actual, vista.moneda)}</p>}
      <ResumenLote vista={vista} deposito={enlace?.deposito} />
      {!soloConsulta && !vista.bloqueo && !confirmar.data && <Confirmar key={vista.revision} ocupado={confirmar.isPending || q.isFetching}
        vista={vista} enviar={motivo => confirmar.mutate({ vista, motivo })} />}
    </section>
  );
}

function Confirmar({ vista, ocupado, enviar }: { vista: DatosLote; ocupado: boolean; enviar: (motivo: string) => void }) {
  const id = useId();
  const [abierto, abrir] = useState(false);
  const [motivo, escribir] = useState("");
  const [revisado, revisar] = useState(false);
  if (!abierto) return <Button type="button" disabled={ocupado} onClick={() => abrir(true)}>Revisar corrección del lote</Button>;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Motivo de la corrección (mínimo 10 caracteres)</Label>
      <Textarea id={id} disabled={ocupado} maxLength={400} value={motivo} onChange={e => escribir(e.target.value)} />
      <div className="flex items-start gap-2">
        <Checkbox id={id + "-ok"} disabled={ocupado} checked={revisado} onCheckedChange={v => revisar(v === true)} />
        <Label htmlFor={id + "-ok"} className="font-normal">Revisé cada reemplazo y el importe que quedará en el auxiliar.</Label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={ocupado || !revisado || motivo.trim().length < 10} onClick={() => enviar(motivo)}>
          {ocupado ? "Verificando…" : "Ajustar a " + formatCurrency(vista.vigente, vista.moneda)}
        </Button>
        <Button type="button" variant="outline" disabled={ocupado} onClick={() => { abrir(false); revisar(false); escribir(""); }}>Cancelar</Button>
      </div>
    </div>
  );
}
