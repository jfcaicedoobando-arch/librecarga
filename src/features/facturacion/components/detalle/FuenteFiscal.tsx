import { z } from "zod";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFechaHoraTexto } from "@/lib/formatters/dates";
import type { FacturaDetalle } from "../../types/detalle";
import type { VistaRep } from "../../services/sustitucionRep";
import { conflictoSat, incidenciaCancelacion } from "./presentacionSustitucionRep";

export const sinFechaFiscal = "Registro local · sin fecha de verificación";

export function VigenciaFactura({ factura }: {
  factura: Pick<FacturaDetalle, "uuid_fiscal" | "uuid_estatus_sat" | "uuid_verificado_fecha">;
}) {
  if (!factura.uuid_fiscal) return null;
  const fecha = z.iso.datetime({ offset: true }).safeParse(factura.uuid_verificado_fecha);
  const estado = factura.uuid_estatus_sat?.trim();
  const fuente = fecha.success
    ? "Consulta al SAT registrada el " + formatFechaHoraTexto(fecha.data) + " (CDMX)" : sinFechaFiscal;
  return <section aria-label="Vigencia fiscal de la factura" className="lc-section text-body-sm">
    <p className="font-medium">CFDI de la factura · {fecha.success && estado && estado !== "Error" ? estado : "Vigencia sin confirmar"}</p>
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

interface ConsultaRep {
  vista: VistaRep;
  ultimaConsultaSat?: string;
  actualizarSat?: () => void;
  ocupado?: boolean;
}

function cancelabilidadSat(sat: NonNullable<VistaRep["vigenciaSat"]>) {
  if (sat.estatusCancelacion === "En proceso" && sat.cancelabilidad === "No cancelable") {
    return "No cancelable · Ya hay una solicitud en curso";
  }
  return sat.cancelabilidad ?? "Cancelabilidad sin confirmar";
}

function ResultadoSat({ vista, revisar }: { vista: VistaRep; revisar: boolean }) {
  const sat = vista.vigenciaSat;
  const confirmado = sat && sat.estado !== "No verificable";
  const alerta = revisar ? conflictoSat(vista) : incidenciaCancelacion(vista);
  return <div className="min-w-0 space-y-1" role={revisar ? "status" : undefined}>
    <p className={alerta ? "font-medium text-destructive" : "font-medium"}>
      REP original ante el SAT · {confirmado ? sat.estado : "Vigencia sin confirmar"}
    </p>
    {confirmado && <p>{cancelabilidadSat(sat)}</p>}
    {confirmado && sat.estatusCancelacion && <p>Cancelación · {sat.estatusCancelacion}</p>}
    {sat?.consultadoEl && <p className="text-muted-foreground">
      {confirmado ? "Consulta al SAT" : "Último intento"} · <time dateTime={sat.consultadoEl}>{formatFechaHoraTexto(sat.consultadoEl)} (CDMX)</time>
    </p>}
    {revisar && !confirmado && <p>Verifica la vigencia en el portal del SAT antes de autorizar.</p>}
  </div>;
}

function VigenciaOriginal({ vista, actualizarSat, ocupado, ultimaConsultaSat }: ConsultaRep) {
  const revisar = ["preparada", "emitido", "bloqueada", "coincide"].includes(vista.fase);
  if (vista.fase === "finalizada") return null;
  if (vista.vigenciaSat?.estado === "Pruebas") return <p>REP de pruebas · Sin consulta al SAT</p>;
  // La fecha anterior sólo da contexto al seguimiento. No sustituye un cotejo nuevo ni habilita acciones.
  const historica = vista.fase === "cancelando" && ultimaConsultaSat &&
    (!vista.vigenciaSat || vista.vigenciaSat.estado === "No verificable");
  if (!vista.vigenciaSat && !revisar && !historica) return <p className="text-muted-foreground">{sinFechaFiscal} del REP original.</p>;
  return <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
    <ResultadoSat vista={vista} revisar={revisar} />
    {historica && <p className="text-muted-foreground">Consulta anterior al SAT · <time dateTime={ultimaConsultaSat}>
      {formatFechaHoraTexto(ultimaConsultaSat)} (CDMX)</time>. No confirma la cancelación.</p>}
    {revisar && actualizarSat && <Button variant="outline" size="sm" type="button" disabled={ocupado} onClick={actualizarSat}>
      <RefreshCw aria-hidden />Consultar SAT
    </Button>}
  </div>;
}

export function SeguimientoFiscal({ vista: v, ...consulta }: ConsultaRep) {
  return <section aria-label="Cobro y trámite fiscal" className="lc-section space-y-1 text-body-sm">
    <p>Cobro registrado · {v.fiscal
      ? v.fiscal.conciliado ? "Abono conciliado" : "Abono por validar"
      : "Revisa la conciliación del movimiento en Tesorería"}</p>
    <p>REP sustituto · {v.sustituto ? "Timbrado" : "Sin timbre confirmado"}</p>
    <p>Acuse de cancelación del original · {estadoAcuse(v.fase)}</p>
    <VigenciaOriginal vista={v} {...consulta} />
  </section>;
}
