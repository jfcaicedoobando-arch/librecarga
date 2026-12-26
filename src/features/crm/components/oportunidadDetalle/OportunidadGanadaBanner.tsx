import { Link } from "react-router";
import { Trophy } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { usePermissions } from "@/hooks/shared";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";

interface Props {
  cotizacionGanadoraId: string | null;
  embarqueGanadorId: string | null;
}

export function OportunidadGanadaBanner({ cotizacionGanadoraId, embarqueGanadorId }: Props) {
  const { role } = usePermissions();
  const puedeVerEmbarque = hasRouteAccess(role, "/embarques/:id");
  if (!cotizacionGanadoraId && !embarqueGanadorId) return null;
  return (
    <Alert variant="success">
      <Trophy className="size-4" aria-hidden />
      <AlertTitle>Oportunidad ganada</AlertTitle>
      <AlertDescription className="text-body-sm">
        {cotizacionGanadoraId && (
          <>
            Cotización:{" "}
            <Link to={`/cotizaciones/${cotizacionGanadoraId}`} className="underline">
              ver cotización
            </Link>
          </>
        )}
        {cotizacionGanadoraId && embarqueGanadorId && " · "}
        {embarqueGanadorId && (
          <>
            Embarque:{" "}
            {puedeVerEmbarque ? (
              <Link to={`/embarques/${embarqueGanadorId}`} className="underline">
                ver embarque
              </Link>
            ) : (
              <span>generado</span>
            )}
          </>
        )}
      </AlertDescription>
    </Alert>
  );
}
