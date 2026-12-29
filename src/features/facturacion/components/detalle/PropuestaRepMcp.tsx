import { useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import type { PagoRow } from "./FacturaPagosTabla";
import { nombreRep } from "./nombreRep";
import { SustituirRep } from "./SustituirRep";

interface Props {
  pagos?: PagoRow[];
  cargando?: boolean;
  error?: boolean;
  organizacion: string;
  factura: string;
  editable: boolean;
}

export function PropuestaRepMcp(props: Props) {
  const enRuta = useInRouterContext();
  if (!enRuta || props.cargando || props.error || !props.pagos) return null;
  return <EnlacePropuesta {...props} pagos={props.pagos} />;
}

function EnlacePropuesta({ pagos, organizacion, factura, editable }: Props & { pagos: PagoRow[] }) {
  const [params] = useSearchParams();
  if (!params.has("mcpRep")) return null;
  const solicitud = z.uuid().safeParse(params.get("mcpRep"));
  const pago = pagos.find(p => p.id === params.get("pago") && p.organization_id === organizacion && p.factura_id === factura);
  if (!solicitud.success || !pago?.uuid_rep || pago.estado_rep !== "Timbrado" ||
    pago.rep_cancelado_en || pago.rep_cancellation_status !== "none") {
    return <p role="status">La propuesta no corresponde a un REP vigente de esta factura. Consulta el estado del cobro.</p>;
  }
  if (!editable) return <p role="status">Solicita a Contabilidad que revise la propuesta de sustitución.</p>;
  const clave = [organizacion, factura, solicitud.data, pago.id].join("/");
  return <Revision key={clave} solicitud={solicitud.data} id={pago.id} factura={factura} pago={pago}
    folio={[pago.serie_rep, pago.folio_rep].join("")} uuid={pago.uuid_rep} />;
}

function Revision({ solicitud, id, factura, folio, uuid, pago }: {
  solicitud: string; id: string; factura: string; folio: string; uuid: string; pago: PagoRow;
}) {
  // El canje refresca la fila. La confirmación pertenece al UUID abierto, nunca al nuevo.
  const [original] = useState({ uuid, folio });
  const [abierta, abrir] = useState(false);
  const [finalizada, finalizar] = useState(false);
  if (!finalizada && original.uuid !== uuid) return <p role="status">Cambió el REP. Consulta el historial del cobro.</p>;
  return (
    <div className="lc-section mb-3 flex flex-wrap items-center justify-between gap-3">
      {finalizada ? <p role="status">Se completó la sustitución del {nombreRep(original.folio)}. Consulta el historial del cobro.</p> : <>
      <div>
        <p className="text-body-sm font-medium">Propuesta del asistente · {nombreRep(original.folio)}</p>
        <p className="text-body-sm text-muted-foreground">Revisa el cobro, el tipo de cambio y los impuestos antes de autorizar cada paso.</p>
      </div>
      <Button type="button" variant="outline" onClick={() => abrir(true)}>Revisar sustitución</Button>
      </>}
      {abierta && <SustituirRep id={id} uuid={original.uuid} factura={factura} pago={pago}
        propuestaMcp={solicitud} folio={original.folio} cerrar={() => abrir(false)} alFinalizar={() => finalizar(true)} />}
    </div>
  );
}
