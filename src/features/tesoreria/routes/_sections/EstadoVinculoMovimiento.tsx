import { Link } from "react-router";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { estadoAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import type { MovimientoEstadoCuenta } from "@/features/tesoreria/domain/estadoCuenta";
import type { VinculoPdfMovimiento } from "@/features/tesoreria/hooks/useVinculosPdfPorMovimiento";

export function EstadoVinculoMovimiento({ movimiento, vinculo }: {
  movimiento: MovimientoEstadoCuenta;
  vinculo?: VinculoPdfMovimiento;
}) {
  if (!vinculo) {
    return <StatusBadge domain="conciliacion" status={estadoAuxiliar(movimiento)} className="text-2xs" />;
  }

  const parcial = vinculo.estado === "parcial";
  return (
    <div className="space-y-1">
      <StatusBadge domain="conciliacion" status={parcial ? "Parcial" : "Vinculado al banco"}
        label={parcial ? "Vínculo parcial al PDF" : "Vinculado al PDF"} className="text-2xs" />
      {vinculo.href && <Link to={vinculo.href} className="block text-body-sm text-primary hover:underline">Ver evidencia bancaria</Link>}
    </div>
  );
}
