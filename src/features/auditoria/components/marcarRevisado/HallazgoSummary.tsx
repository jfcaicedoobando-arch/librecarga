import { Clock } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import type { AuditoriaRevision, HallazgoAuditoria } from "@/features/auditoria/types";

interface Props {
  hallazgo: HallazgoAuditoria;
  revisionExistente: AuditoriaRevision | null;
  snoozeActivo: boolean;
}

export function HallazgoSummary({ hallazgo, revisionExistente, snoozeActivo }: Props) {
  return (
    <div className="text-body-sm space-y-1 pt-1 text-muted-foreground">
      <div>
        <span className="font-medium text-foreground">Expediente:</span>{" "}
        <span className="font-mono tabular-nums">{hallazgo.expediente}</span>
      </div>
      <div>
        <span className="font-medium text-foreground">Cliente:</span>{" "}
        {hallazgo.cliente_nombre || "—"}
      </div>
      <div className="text-foreground/80 pt-1">{hallazgo.detalle}</div>
      {hallazgo.documentos_faltantes?.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-1">
          {hallazgo.documentos_faltantes.map((d) => (
            <Badge key={d} variant="secondary" className="text-label font-normal">
              {d}
            </Badge>
          ))}
        </div>
      )}
      {snoozeActivo && (
        <Alert variant="warning" className="mt-2 py-2.5 px-3 [&>svg]:left-3 [&>svg]:top-3 [&>svg~*]:pl-6">
          <Clock className="h-4 w-4" aria-hidden="true" />
          <AlertTitle className="text-body-sm">Silenciado hasta {revisionExistente?.snoozed_until}</AlertTitle>
          {revisionExistente?.snooze_motivo && (
            <AlertDescription className="text-body-sm text-muted-foreground mt-0.5">
              {revisionExistente.snooze_motivo}
            </AlertDescription>
          )}
        </Alert>
      )}
    </div>
  );
}
