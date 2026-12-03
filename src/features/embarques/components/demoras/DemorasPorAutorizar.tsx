import { useState } from "react";
import { Clock, ShieldCheck, XCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { formatCurrency } from "@/lib/formatters";
import { useDemorasPorAutorizar } from "../../hooks/useDemorasPorAutorizar";
import type { DemoraPendiente } from "../../domain/demorasAutorizacion";
import { RechazarDemoraDialog } from "./RechazarDemoraDialog";

/** Aviso en la ficha del embarque con las demoras que esperan autorización. */
export function DemorasPorAutorizar({ embarqueId }: { embarqueId: string }) {
  const { isAdmin } = usePermissions();
  const { query, mutation } = useDemorasPorAutorizar(embarqueId);
  const [rechazo, setRechazo] = useState<DemoraPendiente | null>(null);
  const pendientes = query.data ?? [];
  if (pendientes.length === 0) return null;
  return <Alert variant="warning" data-testid="demoras-por-autorizar">
    <Clock className="size-4" />
    <AlertTitle>Demoras pendientes de autorización</AlertTitle>
    <AlertDescription className="space-y-2">
      {!isAdmin && <p>Un administrador debe autorizarlas antes de proformarlas o pagarlas.</p>}
      <ul className="space-y-2">
        {pendientes.map((d) => <li key={`${d.tipo}-${d.id}`} className="flex flex-wrap items-center gap-2">
          <Badge variant="warning" size="xs">{d.tipo === "costo" ? "Costo" : "Venta"}</Badge>
          <span className="font-medium">{d.descripcion}</span>
          <span className="tabular-nums">{formatCurrency(d.monto, d.moneda)}</span>
          {isAdmin && <span className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" disabled={mutation.isPending}
              onClick={() => mutation.mutate({ id: d.id, tipo: d.tipo, decision: "autorizar" })}>
              <ShieldCheck className="mr-2 h-4 w-4" /> Autorizar
            </Button>
            <Button size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => setRechazo(d)}>
              <XCircle className="mr-2 h-4 w-4" /> Rechazar
            </Button>
          </span>}
        </li>)}
      </ul>
    </AlertDescription>
    {rechazo && <RechazarDemoraDialog descripcion={rechazo.descripcion} busy={mutation.isPending}
      onClose={() => setRechazo(null)}
      onReject={(motivo) => mutation.mutate({ id: rechazo.id, tipo: rechazo.tipo, decision: "rechazar", motivo },
        { onSuccess: () => setRechazo(null) })} />}
  </Alert>;
}
