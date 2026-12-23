import { Link } from "react-router";
import { Landmark } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/PageHeader";

export function EncabezadoConciliacion({ cuentaId }: { cuentaId?: string | null }) {
  return (
    <PageHeader
      title="Conciliación bancaria"
      description="Importa el estado de cuenta y empareja con CxC/CxP"
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to={`${ROUTES.TESORERIA_ESTADO_CUENTA}${cuentaId ? `?cuenta=${cuentaId}` : ""}`}>
            <Landmark className="h-4 w-4" aria-hidden /> Ver estado de cuenta
          </Link>
        </Button>
      }
    />
  );
}
