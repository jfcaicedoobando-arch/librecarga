import { useState, type ComponentProps, type ReactElement } from "react";
import { Clock, FileCheck2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useEstadosRep } from "../../hooks/useEstadosRep";
import type { EstadoRepAbierto } from "../../services/estadosRep";
import { FacturaPagosTabla, type PagoRow } from "./FacturaPagosTabla";
import { DescargasRep } from "./DescargasRep";
import { SustituirRep } from "./SustituirRep";
import { sinFechaFiscal } from "./FuenteFiscal";
import { foliosRep, nombreRep } from "./nombreRep";
import { seguimientoCancelacion } from "./presentacionSustitucionRep";

type Props = ComponentProps<typeof FacturaPagosTabla>;

function elegible(p: PagoRow, props: Props) {
  return p.organization_id === props.organizationId && p.factura_id === props.facturaId
    && p.estado_rep === "Timbrado" && !!p.uuid_rep && !p.rep_cancelado_en
    && p.rep_cancellation_status === "none";
}

export function HistorialPagos(props: Props) {
  if (!props.organizationId || !props.canEdit || props.soloLectura || !props.pagos.some(p => elegible(p, props))) {
    return <FacturaPagosTabla {...props} />;
  }
  return <HistorialConRep key={props.organizationId + props.facturaId} {...props} organizationId={props.organizationId} />;
}

function HistorialConRep(props: Props & { organizationId: string }) {
  const { canEmitirFactura, role } = usePermissions();
  // Mismos roles que ROLES_COBRANZA_FISCAL. El permiso de edición general también incluye Tesorería.
  if (!canEmitirFactura && role !== "ejecutivo_cobranza") {
    const pagos = props.pagos.map((p): PagoRow => elegible(p, props) ? { ...p, sustitucion: "sin_permiso" } : p);
    return <FacturaPagosTabla {...props} pagos={pagos} />;
  }
  return <HistorialFiscal {...props} />;
}

const mensajes = {
  emitiendo: ["Sustitución por verificar", "Falta confirmar el timbrado o validar el XML. Revisa el estado antes de continuar. No vuelvas a timbrar."],
  emitido: ["Sustituto timbrado", "El XML está verificado. Sigue pendiente la cancelación del REP original."],
  cancelando: ["Cancelación del original en trámite", seguimientoCancelacion],
  rechazada: ["Cancelación rechazada o vencida", "Consulta ambos UUID con Contabilidad. No vuelvas a timbrar."],
};

function AvisoRep({ pago, estado, revisar }: { pago: PagoRow; estado: EstadoRepAbierto; revisar: () => void }) {
  const [titulo, mensaje] = mensajes[estado.fase];
  const folio = [pago.serie_rep, pago.folio_rep].join("");
  const verificado = estado.fase === "emitido";
  const Icono = verificado ? FileCheck2 : Clock;
  return (
    <Alert role="status" variant={estado.fase === "rechazada" ? "warning" : "info"}>
      <Icono className="size-5" aria-hidden />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 w-80 grow">
          <AlertTitle className="wrap-anywhere leading-snug">
            {foliosRep(folio, estado.folio)} · {titulo}
          </AlertTitle>
          <AlertDescription className="text-body-sm">{mensaje}
            {estado.folio && estado.fase !== "emitiendo" && <span className="block">Sustituto {estado.folio} timbrado · Se conserva el mismo cobro.</span>}
            {estado.fase !== "cancelando" && <span className="block text-muted-foreground">{sinFechaFiscal}</span>}
          </AlertDescription>
          {estado.sustituto && <div className="mt-2 flex flex-wrap items-center gap-2 text-body-sm">
            <span className="font-medium wrap-anywhere">REP sustituto {estado.folio}</span>
            <DescargasRep pagoId={pago.id} uuid={estado.sustituto} tipo="sustituto" folio={estado.folio} />
          </div>}
        </div>
        <Button type="button" variant="outline" size="sm" className="min-h-11 md:min-h-9"
          aria-label={`Revisar sustitución de ${nombreRep(folio)}`} onClick={revisar}>Revisar sustitución</Button>
      </div>
    </Alert>
  );
}

function HistorialFiscal(props: Props & { organizationId: string }) {
  const { data, isError, isFetching, refetch } = useEstadosRep(props.organizationId, props.facturaId);
  const [abierto, abrir] = useState<PagoRow | null>(null);
  const intento = abierto && data?.get(abierto.id);
  const avisos: ReactElement[] = [];
  const pagos = props.pagos.map((p): PagoRow => {
    if (!elegible(p, props)) return p;
    const estado = data?.get(p.id);
    if (!isError && estado && estado.original.toUpperCase() === p.uuid_rep?.toUpperCase()) {
      avisos.push(<AvisoRep key={p.id} pago={p} estado={estado} revisar={() => abrir(p)} />);
      return { ...p, sustitucion: "abierta" };
    }
    return !data || isError || estado ? { ...p, sustitucion: "sin_verificar" } : p;
  });
  return <>
    {isError && <Alert variant="warning">
      <AlertTitle>No se pudieron consultar las sustituciones de REP</AlertTitle>
      <AlertDescription>Los importes corresponden a los cobros registrados.
        <Button type="button" variant="link" disabled={isFetching} onClick={() => void refetch()}>Reintentar</Button>
      </AlertDescription>
    </Alert>}
    {avisos}
    {/* La ventana pertenece al cobro, aunque la tabla cambie a tarjetas o se refresque la fila. */}
    <FacturaPagosTabla {...props} pagos={pagos} onSustituir={abrir} />
    {abierto?.uuid_rep && <SustituirRep id={abierto.id} factura={props.facturaId} uuid={abierto.uuid_rep} pago={abierto}
      seguimiento={intento && intento.original.toUpperCase() === abierto.uuid_rep.toUpperCase() ? intento : undefined}
      folio={[abierto.serie_rep, abierto.folio_rep].join("")} cerrar={() => abrir(null)} />}
  </>;
}
