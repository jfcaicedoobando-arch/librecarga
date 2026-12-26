import { Calendar, ArrowRight, Package } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Link } from "react-router";
import { ROUTES } from "@/constants/routes";
import { ModoIcon } from "@/components/shared/ModoIcon";
import { formatDate } from "@/lib/formatters";
import { diffDiasCivilUtc } from "@/lib/date/dateOnly";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import { cn } from "@/lib/utils";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import { useDrilldownRow } from "@/components/shared/dataTable/useDrilldownRow";

function etaProximityClass(dias: number | null): string {
  if (dias === null || dias < 0) return "text-muted-foreground";
  if (dias < 3) return "text-destructive";
  if (dias < 7) return "text-warning";
  return "text-accent";
}

interface ArriboItem {
  id: string;
  expediente: string | null;
  modo: string;
  estado?: string | null;
  eta?: string | null;
  puerto_destino?: string | null;
  aeropuerto_destino?: string | null;
  ciudad_destino?: string | null;
}

interface Props {
  items: ArriboItem[];
}

export function PortalProximosArribosCard({ items }: Props) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Calendar className="size-4 text-accent" />
            Próximos Arribos
          </CardTitle>
          <Button asChild variant="ghost" size="sm" className="text-body-sm min-h-11 md:min-h-0 md:h-7">
            <Link to={ROUTES.PORTAL_EMBARQUES}>
              Ver todos <ArrowRight className="h-3 w-3 ml-1" />
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <EmptyStateInline icon={Package} message="No hay arribos próximos." />
        ) : (
          <div className="space-y-2">
            {items.map((e) => (
              <ArriboRow key={e.id} e={e} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ArriboRow({ e }: { e: ArriboItem }) {
  const hoy = useDiaNegocio();
  const dias = e.eta ? diffDiasCivilUtc(hoy, e.eta.slice(0, 10)) : null;
  const proximidad = dias === 0 ? "Hoy" : dias === 1 ? "Mañana"
    : dias !== null && dias > 0 ? `En ${dias} días` : null;
  const expediente = labelExpediente(e.expediente, e.id, e.estado);
  const nav = useDrilldownRow({
    href: `/portal/embarques/${e.id}`,
    ariaLabel: proximidad ? `Ver embarque ${expediente} · ETA: ${proximidad}` : `Ver embarque ${expediente}`,
  });
  return (
    <div
      {...nav}
      className={cn(nav.className, "flex items-center justify-between p-3 rounded-lg border hover:bg-muted/50 transition-colors group")}
    >
      <div className="flex items-center gap-3 min-w-0">
        <ModoIcon modo={e.modo} size={16} circle className="shrink-0" />
        <div className="min-w-0">
          <p className="font-medium text-body truncate font-mono tabular-nums">{expediente}</p>
          <p className="text-body-sm text-muted-foreground truncate">
            {e.puerto_destino || e.aeropuerto_destino || e.ciudad_destino || "—"}
          </p>
        </div>
      </div>
      <div className="text-right shrink-0 ml-2">
        <p className={cn("text-body-sm font-semibold tabular-nums", etaProximityClass(dias))}>
          {e.eta ? formatDate(e.eta, "dd MMM") : "—"}
        </p>
        {proximidad && <p className="text-label text-muted-foreground">{proximidad}</p>}
      </div>
    </div>
  );
}
