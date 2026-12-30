import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useBuscarSustituto } from "../../hooks/useBuscarSustituto";
import { sinFechaFiscal } from "../detalle/FuenteFiscal";
import { nombreRep } from "../detalle/nombreRep";
import { DocumentoRep } from "../detalle/DescargasRep";

type Props = { org: string; termino: string; vacio: ReactNode };

const estado = {
  emitido: "Sustituto timbrado. Falta cancelar el original.",
  cancelando: "Cancelación del original en trámite. Acuse pendiente.",
  rechazada: "Cancelación rechazada o vencida. Revisa ambos comprobantes.",
};

export function ResultadosSustituto(props: Props) {
  const { canEmitirFactura, role } = usePermissions();
  if (!canEmitirFactura && role !== "ejecutivo_cobranza") return props.vacio;
  return <Consulta {...props} />;
}

function Consulta({ org, termino, vacio }: Props) {
  const { data, isError, isFetching, refetch } = useBuscarSustituto(org, termino);
  if (isFetching) return <p role="status" className="p-4 text-body-sm">Buscando el REP sustituto…</p>;
  if (isError || !data) return <Alert variant="warning">
    <AlertTitle>No se pudo verificar el REP sustituto</AlertTitle>
    <AlertDescription>Intenta con el UUID completo o abre la factura desde Cobros.
      <Button type="button" variant="link" onClick={() => void refetch()}>Reintentar</Button>
    </AlertDescription>
  </Alert>;
  if (!data.length) return vacio;
  return data.map(c => <Alert role="status" key={c.pago_id} variant={c.fase === "rechazada" ? "warning" : "info"}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 grow">
        <AlertTitle className="wrap-anywhere">{nombreRep(c.folio)} · Factura {c.factura_numero}</AlertTitle>
        <AlertDescription className="text-body-sm">
          {estado[c.fase]}
          {c.fase !== "emitido" && <span className="block">Sustituto timbrado · Se conserva el mismo cobro.</span>}
          <span className="block text-muted-foreground">{sinFechaFiscal}</span>
        </AlertDescription>
      </div>
      <Button asChild variant="outline" size="sm" className="min-h-11 md:min-h-9">
        <a href={`/facturacion/${c.factura_id}?tab=cobros#cobro-${c.pago_id}`}>Ver cobro de {c.factura_numero}</a>
      </Button>
    </div>
    <dl className="mt-3 grid gap-3 text-body-sm">
      <DocumentoRep pagoId={c.pago_id} uuid={c.sustituto} tipo="sustituto" folio={c.folio} titulo="UUID del sustituto" />
      <DocumentoRep pagoId={c.pago_id} uuid={c.original} tipo="original" titulo="UUID del original" />
    </dl>
  </Alert>);
}
