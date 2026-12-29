import { Link, useLocation } from "react-router";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { esUuid } from "@/lib/esUuid";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { Landmark } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { mesBancarioValido, nombreMesBancario } from "../../domain/periodoBancarioUrl";

function origenCobro(estado: unknown) {
  if (!estado || typeof estado !== "object" || !("from" in estado) || typeof estado.from !== "string") return null;
  const partes = /^\/facturacion\/([\da-f-]+)\?tab=cobros#cobro-([\da-f-]+)$/i.exec(estado.from);
  return partes && esUuid(partes[1]) && esUuid(partes[2]) ? estado.from : null;
}

export function EncabezadoConciliacion({ cuentaId, mes }: { cuentaId?: string | null; mes?: string }) {
  const { role } = usePermissions();
  const cobro = origenCobro(useLocation().state);
  const periodo = cuentaId ? mesBancarioValido(mes) : null;
  const params = new URLSearchParams();
  if (cuentaId) params.set("cuenta", cuentaId);
  if (periodo) params.set("mes", periodo);
  const query = params.toString();
  const etiquetaMes = nombreMesBancario(periodo);
  return (
    <PageHeader
      title="Conciliación bancaria"
      description="Vincula cargos y abonos del banco con pagos y cobros registrados"
      actions={
        <>
          {cobro && hasRouteAccess(role, cobro.split("?")[0]) &&
            <Button asChild variant="link" size="sm"><Link to={cobro}>Volver al cobro</Link></Button>}
          <Button asChild variant="outline" size="sm">
            <Link to={`${ROUTES.TESORERIA_ESTADO_CUENTA}${query ? `?${query}` : ""}`}>
              <Landmark className="size-4" aria-hidden />
              {etiquetaMes ? `Ver auxiliar de ${etiquetaMes}` : "Ver estado de cuenta"}
            </Link>
          </Button>
        </>
      }
    />
  );
}
