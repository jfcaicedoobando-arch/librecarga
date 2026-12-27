import { useRefacturacionExpediente, useUltimoCasoRefacturacion } from "../../hooks/useRefacturacionExpediente";
import type { RefacturacionExpediente } from "../../services/refacturacionExpediente";

function useReasignacion(factura: string) {
  const caso = useUltimoCasoRefacturacion(factura);
  const { expediente, isError } = useRefacturacionExpediente(caso.data ?? null);
  if (caso.isError || isError || !expediente || caso.data !== expediente.caso.id) return null;
  return identificarReasignacion(expediente);
}

function identificarReasignacion(exp: RefacturacionExpediente) {
  const { factura_original: origen, factura_nueva: destino, caso, pagos } = exp;
  if (caso.estado === "cancelado" || !origen || !destino || origen.id === destino.id || pagos.length !== 2) return null;
  const baja = pagos.find(p => !p.es_nuevo && p.factura_id === origen.id && p.deleted_at);
  const alta = pagos.find(p => p.es_nuevo && p.factura_id === destino.id && !p.deleted_at && p.estado_rep !== "Cancelado");
  if (!baja || !alta || baja.id === alta.id || destino.cancelado_en || destino.estado === "Cancelada") return null;
  return { origen, destino, caso, baja, alta };
}

export function AntecedenteCobro({ factura, pago, anterior }: { factura: string; pago: string; anterior: string }) {
  const trazabilidad = useReasignacion(factura);
  if (!trazabilidad || trazabilidad.destino.id !== factura || trazabilidad.alta.id !== pago
    || trazabilidad.baja.id !== anterior) return null;
  const { origen, caso } = trazabilidad;
  return <p>Reasignado desde {[origen.numero, caso.cliente_origen, origen.estado].filter(Boolean).join(" · ")}</p>;
}

export function SinCobrosVigentes({ factura }: { factura: string }) {
  const datos = useReasignacion(factura);
  const destino = datos?.origen.id === factura && datos.destino.numero;
  return <div className="space-y-1 py-4 text-center text-body-sm">
    <p>Sin cobros vigentes.{destino && ` Pago reasignado a ${destino}.`}</p>
    {destino && <a className="inline-flex min-h-11 items-center text-primary underline" href={`#trazabilidad-${factura}`}>
      Ver trazabilidad
    </a>}
  </div>;
}
