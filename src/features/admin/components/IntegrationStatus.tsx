import { Badge } from "@/components/ui/badge";
import { alerts, type Integration } from "../services/integraciones";

export function IntegrationStatus({ item }: { item: Integration }) {
  if (item.state === "revoked") return <Badge variant="neutral">Revocada</Badge>;
  if (item.state === "connecting") return <Badge variant="info">Sin vincular</Badge>;
  return (
    <div className="flex flex-wrap gap-1">
      {item.state === "paused" && <Badge variant="secondary">Pausa del cliente</Badge>}
      {item.suspended && <Badge variant="warning">Suspensión de LibreCarga</Badge>}
      {item.remoteSuspended && <Badge variant="warning">Suspensión de LibrePaq</Badge>}
      {item.state === "active" && !item.suspended && !item.remoteSuspended && (
        <Badge variant={item.alerts.length || item.errorCode ? "outline" : "success"}>Activa</Badge>
      )}
      {item.alerts.map(code => <Badge key={code} variant="destructive">{alerts[code]}</Badge>)}
      {item.errorCode && !item.alerts.length && <Badge variant="destructive">Error de sincronización</Badge>}
    </div>
  );
}
