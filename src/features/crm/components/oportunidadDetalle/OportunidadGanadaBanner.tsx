import { Link } from "react-router";
import { Trophy } from "lucide-react";
import { usePermissions } from "@/hooks/shared";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";

interface Props {
  cotizacionGanadoraId: string | null;
  embarqueGanadorId: string | null;
}

export function OportunidadGanadaBanner({ cotizacionGanadoraId, embarqueGanadorId }: Props) {
  const { effectiveRole } = usePermissions();
  const puedeVerEmbarque = hasRouteAccess(effectiveRole, "/embarques/:id");
  if (!cotizacionGanadoraId && !embarqueGanadorId) return null;
  return (
    <div className="flex items-center gap-3 rounded-lg border border-success/40 bg-success/10 p-3 text-body">
      <Trophy className="size-5 text-success shrink-0" />
      <div className="flex-1">
        <p className="font-medium text-success dark:text-success">
          Oportunidad ganada
        </p>
        <p className="text-body-sm text-muted-foreground">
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
        </p>
      </div>
    </div>
  );
}
