import { useState } from "react";
import { Clock, ShieldCheck, XCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { getErrorMessage } from "@/lib/errors";
import { formatCurrency } from "@/lib/formatters";
import { useDemorasPorAutorizar } from "../../hooks/useDemorasPorAutorizar";
import type { DemoraPendiente } from "../../domain/demorasAutorizacion";
import { RechazarDemoraDialog } from "./RechazarDemoraDialog";

/** Aviso en la ficha del embarque con las demoras que esperan autorización. */
export function DemorasPorAutorizar({ embarqueId }: { embarqueId: string }) {
  const { isAdmin } = usePermissions();
  const { query, mutation } = useDemorasPorAutorizar(embarqueId);
  const [autorizar, setAutorizar] = useState<DemoraPendiente | null>(null);
  const [rechazo, setRechazo] = useState<DemoraPendiente | null>(null);
  if (query.isError) {
    return (
      <ErrorStateInline
        title="No se pudieron verificar demoras pendientes"
        message={getErrorMessage(query.error)}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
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
            <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" disabled={mutation.isPending}
              onClick={() => setAutorizar(d)}>
              <ShieldCheck className="mr-2 size-4" /> Autorizar
            </Button>
            <Button size="sm" variant="ghost"
              className="min-h-11 sm:min-h-9 text-destructive hover:text-destructive hover:bg-destructive/10"
              disabled={mutation.isPending} onClick={() => setRechazo(d)}>
              <XCircle className="mr-2 size-4" /> Rechazar
            </Button>
          </span>}
        </li>)}
      </ul>
    </AlertDescription>
    {autorizar && <ConfirmActionDialog open onOpenChange={(open) => { if (!open) setAutorizar(null); }}
      title="Autorizar demora"
      description={<>Se habilitará para proforma y pago: <strong>{autorizar.tipo === "costo" ? "Costo" : "Venta"}</strong> — {autorizar.descripcion} ({formatCurrency(autorizar.monto, autorizar.moneda)}).</>}
      confirmLabel="Autorizar demora" isPending={mutation.isPending}
      onConfirm={() => mutation.mutate({ id: autorizar.id, tipo: autorizar.tipo, decision: "autorizar" },
        { onSuccess: () => setAutorizar(null) })} />}
    {rechazo && <RechazarDemoraDialog descripcion={rechazo.descripcion} busy={mutation.isPending}
      onClose={() => setRechazo(null)}
      onReject={(motivo) => mutation.mutate({ id: rechazo.id, tipo: rechazo.tipo, decision: "rechazar", motivo },
        { onSuccess: () => setRechazo(null) })} />}
  </Alert>;
}
