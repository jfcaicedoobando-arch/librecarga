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
  const [abierta, abrir] = useState("");
  if (!params.has("mcpRep")) return null;
  const solicitud = z.uuid().safeParse(params.get("mcpRep"));
  const pago = pagos.find(p => p.id === params.get("pago") && p.organization_id === organizacion && p.factura_id === factura);
  if (!solicitud.success || !pago?.uuid_rep || pago.estado_rep !== "Timbrado" ||
    pago.rep_cancelado_en || pago.rep_cancellation_status !== "none") {
    return <p role="status">La propuesta no corresponde a un REP vigente de esta factura. Consulta el estado del cobro.</p>;
  }
  if (!editable) return <p role="status">Solicita a Contabilidad que revise la propuesta de sustitución.</p>;
  const folio = [pago.serie_rep, pago.folio_rep].join("");
  const clave = [solicitud.data, pago.id, pago.uuid_rep].join("/");
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3">
      <div>
        <p className="text-body-sm font-medium">Propuesta del asistente · {nombreRep(folio)}</p>
        <p className="text-body-sm text-muted-foreground">Revisa los importes antes de autorizar cada paso.</p>
      </div>
      <Button type="button" variant="outline" onClick={() => abrir(clave)}>Revisar sustitución</Button>
      {abierta === clave && <SustituirRep key={clave} id={pago.id} uuid={pago.uuid_rep} factura={factura}
        propuestaMcp={solicitud.data} folio={folio} cerrar={() => abrir("")} />}
    </div>
  );
}
