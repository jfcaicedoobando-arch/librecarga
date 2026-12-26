import { Link } from "react-router";
import { Landmark } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";
import { mesBancarioValido, nombreMesBancario } from "../../domain/periodoBancarioUrl";

export function EncabezadoConciliacion({ cuentaId, mes }: { cuentaId?: string | null; mes?: string }) {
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
        <Button asChild variant="outline" size="sm">
          <Link to={`${ROUTES.TESORERIA_ESTADO_CUENTA}${query ? `?${query}` : ""}`}>
            <Landmark className="size-4" aria-hidden />
            {etiquetaMes ? `Ver auxiliar de ${etiquetaMes}` : "Ver estado de cuenta"}
          </Link>
        </Button>
      }
    />
  );
}
