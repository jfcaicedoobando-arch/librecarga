/** Estado de las peticiones del broker (pendiente / autorizada / rechazada). */
import PaginationControls from "@/components/shared/PaginationControls";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { formatDate } from "@/lib/formatters/dates";
import { useMisSolicitudesBroker } from "../hooks/useBrokerPortal";

const ETIQUETA: Record<string, string> = { pendiente: "Pendiente", autorizada: "Autorizada", rechazada: "Rechazada" };

export default function MisSolicitudesBroker() {
  const { consulta: { data, isLoading, isError, isFetching, refetch }, pagination } = useMisSolicitudesBroker();
  const filas = data?.filas ?? [];
  return (
    <section className="space-y-2">
      <SectionHeading>Mis solicitudes</SectionHeading>
      <Card>
        <CardContent className="p-0 divide-y">
          {isError && (
            <ErrorStateInline
              title="No pudimos cargar tus solicitudes"
              message="Reintenta para consultar su estado."
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          )}
          {isLoading && (
            <div role="status">
              <EmptyStateInline loading message="Cargando solicitudes…" />
            </div>
          )}
          {!isLoading && !isError && filas.length === 0 && (
            <EmptyStateInline message="Todavía no has enviado solicitudes." className="p-3" />
          )}
          {filas.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-body-sm">
              <div className="min-w-0">
                <p className="font-medium truncate">{s.empresa}</p>
                <p className="text-muted-foreground">
                  {s.organizacion} · Enviada {formatDate(s.created_at)}
                  {s.resuelto_at ? ` · Resuelta ${formatDate(s.resuelto_at)}` : ""}
                  {s.motivo ? ` · ${s.motivo}` : ""}
                </p>
              </div>
              <Badge variant={s.estado === "autorizada" ? "secondary" : "outline"}>{ETIQUETA[s.estado] ?? s.estado}</Badge>
            </div>
          ))}
          {!isError && <PaginationControls {...pagination} />}
        </CardContent>
      </Card>
    </section>
  );
}
