import { useState } from "react";
import { Replace } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { autorizacion, encabezado, pasoAutorizacion } from "./presentacionSustitucionRep";
import type { PagoRow } from "./FacturaPagosTabla";
import { RevisarCobroRep } from "./BloqueoRep";
import { SeguimientoFiscal } from "./FuenteFiscal";
import { HistorialRep } from "./HistorialRep";
import { CapturaTasaRep } from "./RevisionFiscalRep";
import { ComparacionRep, IdentificadoresRep } from "./ResumenSustitucionRep";
import { useSustitucionRep, type DatosSustitucion } from "../../hooks/useSustitucionRep";

interface Props extends DatosSustitucion {
  pago?: PagoRow;
  cerrar: () => void;
}

function Botones({ estado, cerrar, emitir, cancelar }: {
  estado: ReturnType<typeof useSustitucionRep>; cerrar: () => void; emitir: boolean; cancelar: boolean;
}) {
  const { ocupado, consultar, editar, ejecutar, acepta, vista, soporte } = estado;
  return <>
      <Button variant="outline" type="button" disabled={ocupado} onClick={cerrar}>Cerrar</Button>
      {consultar && !editar && <Button type="button" disabled={ocupado} loading={ocupado && estado.accionActual === "consultar"}
        onClick={estado.actualizarEstado}>Actualizar estado</Button>}
      {(emitir || cancelar) && <Button type="button" disabled={!acepta || ocupado} loading={ocupado && estado.accionActual !== "vista"}
        className="h-auto min-h-11 whitespace-normal md:min-h-10"
        variant={cancelar ? "destructive" : "default"} onClick={() => void ejecutar(emitir ? "timbrar" : "cancelar", vista, emitir ? soporte : undefined)}>
        {emitir ? "Timbrar sustituto" : "Solicitar cancelación del original"}
      </Button>}
  </>;
}

function Tasa({ estado, propuestaMcp }: { estado: ReturnType<typeof useSustitucionRep>; propuestaMcp?: string }) {
  const { editar, ocupado, ejecutar, setEditar, vista, setAcepta } = estado;
  if (propuestaMcp) return null;
  if (editar) return <CapturaTasaRep ocupado={ocupado} revisar={s => void ejecutar("vista", undefined, s)} cerrar={() => setEditar(false)} />;
  if (!vista?.fiscal || !["preparada", "bloqueada", "coincide"].includes(vista.fase)) return null;
  return <Button type="button" variant="outline" disabled={ocupado}
    onClick={() => { setAcepta(false); setEditar(true); }}>Revisar otra tasa documentada</Button>;
}

function RevisionSustitucion({ estado, props, verHistorial }: {
  estado: ReturnType<typeof useSustitucionRep>; props: Props; verHistorial: () => void;
}) {
  const { folio } = props;
  const { vista, acepta, setAcepta, error, ocupado } = estado;
  const { emitir, cancelar } = autorizacion(estado);
  const { nuevo } = encabezado(estado, props.folio, props.seguimiento);
  return (
    <div className="lc-finance lc-comparison space-y-3">
      {ocupado && <p role="status">Verificando el comprobante…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!ocupado && (estado.motivo || vista?.fase === "bloqueada") &&
        <RevisarCobroRep motivo={estado.motivo} pago={props.pago} folio={folio} />}
      {vista?.fase === "finalizada" && <Button type="button" variant="outline" onClick={verHistorial}>Ver historial</Button>}
      {vista && !error && <ComparacionRep v={vista}>
        <SeguimientoFiscal vista={vista} ocupado={ocupado} ultimaConsultaSat={estado.ultimaConsultaSat}
          actualizarSat={estado.editar ? undefined : estado.actualizarSat} />
      </ComparacionRep>}
      {vista && <IdentificadoresRep pagoId={props.id} v={vista} folio={folio} nuevo={nuevo} />}
      <Tasa estado={estado} propuestaMcp={props.propuestaMcp} />
      {(emitir || cancelar) && <label className="flex items-start gap-3 text-body-sm">
        <Checkbox checked={acepta} disabled={ocupado} onCheckedChange={v => setAcepta(v === true)} />
        {emitir ? "Validé el cobro, la fecha, el tipo de cambio, el IVA y la vigencia fiscal. Autorizo timbrar el REP sustituto."
          : "Verifiqué ambos UUID y autorizo cancelar el original."}
      </label>}
    </div>
  );
}

export function SustituirRep(props: Props) {
  return <DialogoSustitucion key={[props.id, props.uuid, props.propuestaMcp].join("/")} {...props} />;
}

function DialogoSustitucion(props: Props) {
  const { cerrar } = props;
  const estado = useSustitucionRep(props);
  const [historial, verHistorial] = useState(false);
  if (!estado.vigente) return <FormDialogShell open icon={Replace} title="Revisión interrumpida"
    onOpenChange={open => { if (!open) cerrar(); }}
    footer={<Button type="button" onClick={cerrar}>Cerrar</Button>}>
    <p role="alert">Cambió la sesión o la organización. Vuelve a abrir el cobro y consulta el estado antes de continuar.</p>
  </FormDialogShell>;
  const { vista, error, ocupado } = estado;
  if (historial && vista?.fase === "finalizada" && vista.sustituto) {
    return <HistorialRep id={props.id} uuid={vista.sustituto} cerrar={() => verHistorial(false)} />;
  }
  const { titulo, descripcion } = encabezado(estado, props.folio, props.seguimiento);
  const { emitir, cancelar } = autorizacion(estado);
  const size = vista?.comparativoMxn ? "4xl" : vista?.fiscal ? "xl" : "md";
  return <FormDialogShell open busy={ocupado} size={size} onOpenChange={open => { if (!open) cerrar(); }}
    icon={Replace} title={<span className="wrap-anywhere">{titulo}</span>}
    stepper={error ? undefined : pasoAutorizacion(vista?.fase)}
    description={descripcion}
    footer={<Botones estado={estado} cerrar={cerrar} emitir={emitir} cancelar={cancelar} />}>
    <RevisionSustitucion estado={estado} props={props} verHistorial={() => verHistorial(true)} />
  </FormDialogShell>;
}
