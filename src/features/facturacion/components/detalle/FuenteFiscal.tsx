import { z } from "zod";
import { formatFechaHoraTexto } from "@/lib/formatters/dates";
import type { FacturaDetalle } from "../../types/detalle";
import type { VistaRep } from "../../services/sustitucionRep";

export const sinFechaFiscal = "Registro local · sin fecha de verificación";

export function VigenciaFactura({ factura }: {
  factura: Pick<FacturaDetalle, "uuid_fiscal" | "uuid_estatus_sat" | "uuid_verificado_fecha">;
}) {
  if (!factura.uuid_fiscal) return null;
  const fecha = z.iso.datetime({ offset: true }).safeParse(factura.uuid_verificado_fecha);
  const estado = factura.uuid_estatus_sat?.trim();
  const fuente = fecha.success
    ? "Consulta al SAT registrada el " + formatFechaHoraTexto(fecha.data) + " (CDMX)" : sinFechaFiscal;
  return <section aria-label="Vigencia fiscal de la factura" className="rounded-lg border p-3 text-body-sm">
    <p className="font-medium">CFDI de la factura · {estado && estado !== "Error" ? estado : "Vigencia sin confirmar"}</p>
    <p className="text-muted-foreground">{fuente}</p>
    <p>El estado de la factura es independiente del cobro y de sus complementos de pago.</p>
  </section>;
}

function estadoAcuse(fase: VistaRep["fase"]) {
  if (fase === "finalizada") return "Guardado en el historial";
  if (fase === "cancelando") return "Pendiente de confirmación";
  if (fase === "rechazada") return "Sin cancelación confirmada";
  return "Sin solicitud confirmada";
}

export function SeguimientoFiscal({ vista: v }: { vista: VistaRep }) {
  return <section aria-label="Cobro y trámite fiscal" className="space-y-1 rounded-lg border p-3 text-body-sm">
    <p>Cobro registrado · {v.fiscal
      ? v.fiscal.conciliado ? "Abono conciliado" : "Abono por validar"
      : "Revisa la conciliación del movimiento en Tesorería"}</p>
    <p>REP sustituto · {v.sustituto ? "Timbrado" : "Sin timbre confirmado"}</p>
    <p>Acuse de cancelación del original · {estadoAcuse(v.fase)}</p>
    <p className="text-muted-foreground">{sinFechaFiscal}. La vigencia de los REP no se consulta aquí al SAT.</p>
  </section>;
}
