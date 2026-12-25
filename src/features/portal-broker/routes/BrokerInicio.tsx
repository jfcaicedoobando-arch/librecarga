/**
 * Portal de Brokers · Mis empresas: empresas que trae el broker y la etapa
 * de sus oportunidades (sólo lectura).
 */
import { Building2 } from "lucide-react";
import PaginationControls from "@/components/shared/PaginationControls";
import { PortalPageShell } from "@/components/layout/portal/PortalPageShell";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useDocumentTitle } from "@/hooks/shared";
import { useBrokerEmpresas } from "../hooks/useBrokerEmpresas";

export default function BrokerInicio() {
  useDocumentTitle("Mis empresas");
  const { consulta: q, pagination } = useBrokerEmpresas();
  const empresas = q.data?.filas ?? [];

  return (
    <PortalPageShell
      icon={<Building2 className="h-6 w-6 text-accent" />}
      title="Mis empresas"
      description="Empresas que trajiste y la etapa en la que va cada oportunidad."
    >
      <CargaGuard
        isLoading={q.isLoading}
        isError={q.isError}
        onRetry={q.refetch}
        errorTitle="No se pudieron cargar tus empresas"
        errorDescription="Revisa tu conexión y vuelve a intentar."
      >
        {empresas.length === 0 ? (
          <EmptyStateInline message="Aún no tienes empresas asignadas."
            hint="Comprueba primero si la empresa ya está registrada."
            action={{ label: "Consultar empresa", to: "/broker/consultar" }} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {empresas.map((e) => (
              <Card key={e.id} className="min-w-0">
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium truncate">{e.nombre}</p>
                    <Badge variant="outline" className="shrink-0">{e.estado}</Badge>
                  </div>
                  <p className="text-body-sm text-muted-foreground">{e.organizacion}</p>
                  {e.oportunidades.length === 0 ? (
                    <EmptyStateInline density="compact" message="Sin oportunidades todavía." />
                  ) : (
                    <ul className="space-y-1">
                      {e.oportunidades.map((o, i) => (
                        <li key={`${o.nombre}-${i}`} className="flex justify-between gap-2 text-body-sm">
                          <span className="truncate">{o.nombre}</span>
                          <Badge variant="secondary" className="shrink-0">{o.etapa}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        <PaginationControls {...pagination} />
      </CargaGuard>
    </PortalPageShell>
  );
}
