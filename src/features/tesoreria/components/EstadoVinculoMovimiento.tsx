import { Link } from "react-router";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { estadoAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import { useVinculosPdfPorMovimiento } from "../hooks/useVinculosPdfPorMovimiento";
import type { MovimientoConciliado } from "../domain/pagoDetalle";
import type { VinculoPdfMovimiento } from "@/features/tesoreria/hooks/useVinculosPdfPorMovimiento";

export function EstadoVinculoMovimiento({ movimiento, vinculo, cerrar }: {
  movimiento: Parameters<typeof estadoAuxiliar>[0];
  vinculo?: VinculoPdfMovimiento;
  cerrar?: () => void;
}) {
  if (!vinculo) {
    return <StatusBadge domain="conciliacion" status={estadoAuxiliar(movimiento)} className="text-2xs" />;
  }

  const parcial = vinculo.estado === "parcial";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <StatusBadge domain="conciliacion" status={parcial ? "Parcial" : "Vinculado al banco"}
        label={parcial ? "Vínculo parcial al PDF" : "Vinculado al PDF"} className="text-2xs" />
      {vinculo.href && <Link to={vinculo.href} onClick={cerrar} className="inline-flex min-h-11 items-center text-body-sm font-medium text-primary underline underline-offset-2 md:min-h-9">Ver evidencia bancaria</Link>}
    </div>
  );
}

export function EstadoPagoBancario({ movimiento, cerrar }: { movimiento: MovimientoConciliado; cerrar?: () => void }) {
  const consulta = useVinculosPdfPorMovimiento([movimiento.id]);
  if (consulta.isFetching) return <span role="status" className="text-body-sm text-muted-foreground">Consultando evidencia…</span>;
  if (consulta.isError) return <span role="alert" className="text-body-sm text-destructive">Evidencia bancaria no disponible</span>;
  return <EstadoVinculoMovimiento movimiento={movimiento} cerrar={cerrar} vinculo={consulta.data?.get(movimiento.id)} />;
}
