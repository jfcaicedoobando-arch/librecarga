import { Link } from "react-router";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { abonoProtegido, estadoAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import { useVinculosPdfPorMovimiento } from "../hooks/useVinculosPdfPorMovimiento";
import type { MovimientoConciliado } from "../domain/pagoDetalle";
import type { VinculoPdfMovimiento } from "@/features/tesoreria/hooks/useVinculosPdfPorMovimiento";

function estadoDelApunte(m: Parameters<typeof estadoAuxiliar>[0], pagos?: boolean) {
  const estado = estadoAuxiliar(m);
  if (abonoProtegido(m)) return {
    estado: m.reintegroConciliado || m.repAgrupado?.folio ? "Registrado" : "Pendiente",
    etiqueta: estado,
    mostrar: true,
  };
  return { estado, etiqueta: pagos && estado === "Pendiente" ? "Sin pago asociado" : undefined, mostrar: pagos };
}

export function EstadoVinculoMovimiento({ movimiento, vinculo, cerrar, pagos }: {
  movimiento: Parameters<typeof estadoAuxiliar>[0];
  vinculo?: VinculoPdfMovimiento;
  pagos?: boolean;
  cerrar?: () => void;
}) {
  const { estado, etiqueta, mostrar } = estadoDelApunte(movimiento, pagos);
  if (!vinculo) return <StatusBadge domain="conciliacion" status={estado} label={etiqueta} />;

  const parcial = vinculo.estado === "parcial";
  const prestamo = !parcial && estado === "Pendiente" && vinculo.prestamo;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <StatusBadge domain="conciliacion" status={parcial ? "Parcial" : "Vinculado al banco"}
        label={prestamo ? prestamo + " · Vinculado al estado bancario" : parcial ? "Vínculo parcial al PDF" : "Vinculado al PDF"} />
      {pagos && !parcial && <span className="text-body-sm tabular-nums">0.00 por aplicar al PDF</span>}
      {mostrar && !prestamo && <span className="text-body-sm text-muted-foreground">
        {vinculo.directo ? "Cargo directo · Revisar en Contabilidad" : etiqueta ?? estado}
      </span>}
      {vinculo.href && <Link to={vinculo.href} onClick={(e) => { e.stopPropagation(); cerrar?.(); }} className="inline-flex min-h-11 items-center text-body-sm font-medium text-primary underline underline-offset-2 md:min-h-9">Ver evidencia bancaria</Link>}
    </div>
  );
}

export function EstadoPagoBancario({ movimiento, cerrar }: { movimiento: MovimientoConciliado; cerrar?: () => void }) {
  const consulta = useVinculosPdfPorMovimiento([movimiento.id]);
  if (consulta.isFetching) return <span role="status" className="text-body-sm text-muted-foreground">Consultando evidencia…</span>;
  if (consulta.isError) return <span role="alert" className="text-body-sm text-destructive">Evidencia bancaria no disponible</span>;
  return <EstadoVinculoMovimiento movimiento={movimiento} cerrar={cerrar} vinculo={consulta.data?.get(movimiento.id)} />;
}
