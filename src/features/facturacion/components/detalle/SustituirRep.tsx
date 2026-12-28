import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Replace } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { sumarMontos } from "@/lib/financial/financialUtils";
import { nombreRep } from "./nombreRep";
import { getErrorMessage } from "@/lib/errors";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { invalidarTrasRep } from "../../hooks/invalidarRep";
import { claveEstadosRep } from "../../hooks/useEstadosRep";
import { solicitarSustitucion, TasaPendienteRep, type AccionSustitucion, type SoporteRep, type VistaRep } from "../../services/sustitucionRep";
import { CapturaTasaRep, RevisionFiscalRep } from "./RevisionFiscalRep";
import { avisarErrorSustitucion, avisarSustitucion, instruccionRep } from "./avisosSustitucionRep";

interface Props {
  id: string;
  uuid: string;
  factura?: string;
  propuestaMcp?: string;
  folio: string;
  cerrar: () => void;
  alFinalizar?: () => void;
}

function ComparacionImportes({ v }: { v: VistaRep }) {
  const diferencia = sumarMontos([v.recibido, -v.anterior]);
  const sentido = diferencia === 0 ? "Los importes coinciden."
    : diferencia < 0 ? "El cobro es menor que el REP." : "El cobro es mayor que el REP.";
  return <div className="grid gap-2 rounded-lg border p-3 tabular-nums wrap-anywhere sm:grid-cols-2">
    <div><p className="text-label text-muted-foreground">REP original</p>
      <strong>{formatCurrency(v.anterior, v.moneda)}</strong></div>
    <div><p className="text-label text-muted-foreground">Cobro recibido</p>
      <strong>{formatCurrency(v.recibido, v.moneda)}</strong></div>
    <div className="border-t pt-2 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-body-sm font-medium">Cobro − REP original</span>
        <strong className="text-section">{formatCurrency(diferencia, v.moneda)}</strong>
      </div>
      <p className="text-body-sm">{sentido}</p>
    </div>
  </div>;
}

function IdentificadorRep({ tipo, uuid }: { tipo: "original" | "sustituto"; uuid: string }) {
  const [aviso, mostrar] = useState("");
  async function copiar() {
    try {
      await navigator.clipboard.writeText(uuid);
      mostrar("UUID " + tipo + " copiado");
    } catch {
      mostrar("Selecciona el UUID " + tipo + " y cópialo manualmente.");
    }
  }
  return <div>
    <dt className="flex flex-wrap items-center justify-between gap-1">
      <span className="text-muted-foreground">UUID {tipo}</span>
      <Button type="button" variant="outline" size="sm" onClick={copiar}>
        <Copy aria-hidden />Copiar {tipo}
      </Button>
    </dt>
    <dd>
      <span className="block select-all text-balance wrap-anywhere font-mono">{uuid}</span>
      <span role="status" className="block text-muted-foreground">{aviso}</span>
    </dd>
  </div>;
}

function Comparacion({ v }: { v: VistaRep }) {
  return <div className="space-y-2">
    <p role="status" className="rounded-lg bg-muted p-3 text-body-sm">
      {instruccionRep(v)}
    </p>
    <ComparacionImportes v={v} />
    <p className="text-body-sm">{formatDate(v.fecha)} · Parcialidad {v.parcialidad} · Aplicado {formatCurrency(v.aplicado, v.divisa)}
      {" · "}Saldo {formatCurrency(v.saldo, v.divisa)}</p>
    <p className="text-body-sm">Equivalencia {v.equivalencia} {v.divisa} por {v.moneda}</p>
    {v.fiscal && <RevisionFiscalRep fiscal={v.fiscal} />}
    <dl className="grid gap-2 text-body-sm">
      {!v.sustituto && <div><dt className="text-muted-foreground">Factura pagada</dt><dd className="select-all text-balance wrap-anywhere font-mono">{v.factura}</dd></div>}
      <IdentificadorRep key={v.original} tipo="original" uuid={v.original} />
      {v.sustituto && <IdentificadorRep key={v.sustituto} tipo="sustituto" uuid={v.sustituto} />}
    </dl>
  </div>;
}

function useSustitucion({ id, uuid, folio, factura, propuestaMcp, alFinalizar }: Props) {
  const qc = useQueryClient();
  const [vista, setVista] = useState<VistaRep>();
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(true);
  const [editar, setEditar] = useState(false);
  const [soporte, setSoporte] = useState<SoporteRep>();
  const pendiente = useRef(false);
  const ejecutar = useCallback(async (accion: AccionSustitucion, anterior?: VistaRep, respaldo?: SoporteRep) => {
    if (pendiente.current) return;
    const scope = captureAuthOperationScope();
    pendiente.current = true;
    setOcupado(true);
    setAcepta(false);
    setError("");
    let finalizada = false;
    try {
      const resultado = await solicitarSustitucion(id, uuid, accion, anterior, { propuestaMcp, soporte: respaldo });
      setVista(resultado);
      setEditar(false);
      setSoporte(respaldo);
      finalizada = resultado.fase === "finalizada";
      if (accion !== "vista" && scope.isCurrent()) avisarSustitucion(id, folio, resultado);
      if (finalizada) {
        alFinalizar?.();
        invalidarTrasRep(qc, factura);
      }
    } catch (e) {
      if (accion !== "vista" && scope.isCurrent()) avisarErrorSustitucion(id, accion, e);
      setError(getErrorMessage(e));
      setEditar(e instanceof TasaPendienteRep && !propuestaMcp);
      setVista(undefined);
    } finally {
      pendiente.current = false;
      setOcupado(false);
      if (accion !== "vista" && factura && !finalizada) {
        void qc.invalidateQueries({ queryKey: claveEstadosRep(factura) });
      }
    }
  }, [id, uuid, folio, qc, factura, propuestaMcp, alFinalizar]);
  useEffect(() => {
    let activo = true;
    void solicitarSustitucion(id, uuid, "vista", undefined, { propuestaMcp }).then(
      datos => { if (activo) setVista(datos); },
      e => { if (activo) { setError(getErrorMessage(e)); setEditar(e instanceof TasaPendienteRep && !propuestaMcp); } },
    ).finally(() => { if (activo) setOcupado(false); });
    return () => { activo = false; };
  }, [id, uuid, propuestaMcp]);
  const consultar = error || ["emitiendo", "cancelando"].includes(vista?.fase ?? "");
  return { vista, acepta, setAcepta, error, ocupado, ejecutar, consultar, editar, setEditar, soporte };
}

function Botones({ estado, cerrar, emitir, cancelar }: {
  estado: ReturnType<typeof useSustitucion>; cerrar: () => void; emitir: boolean; cancelar: boolean;
}) {
  const { ocupado, consultar, editar, ejecutar, acepta, vista, soporte } = estado;
  return <>
      <Button variant="outline" type="button" disabled={ocupado} onClick={cerrar}>Cerrar</Button>
      {consultar && !editar && <Button type="button" disabled={ocupado} onClick={() => void ejecutar("consultar")}>Actualizar estado</Button>}
      {(emitir || cancelar) && <Button type="button" disabled={!acepta || ocupado} loading={ocupado}
        className="h-auto min-h-11 whitespace-normal md:min-h-10"
        variant={cancelar ? "destructive" : "default"} onClick={() => void ejecutar(emitir ? "timbrar" : "cancelar", vista, emitir ? soporte : undefined)}>
        {emitir ? "Timbrar sustituto" : "Solicitar cancelación del original"}
      </Button>}
  </>;
}

function Tasa({ estado, propuestaMcp }: { estado: ReturnType<typeof useSustitucion>; propuestaMcp?: string }) {
  const { editar, ocupado, ejecutar, setEditar, vista, setAcepta } = estado;
  if (propuestaMcp) return null;
  if (editar) return <CapturaTasaRep ocupado={ocupado} revisar={s => void ejecutar("vista", undefined, s)} cerrar={() => setEditar(false)} />;
  if (!vista?.fiscal || !["preparada", "bloqueada", "coincide"].includes(vista.fase)) return null;
  return <Button type="button" variant="outline" disabled={ocupado}
    onClick={() => { setAcepta(false); setEditar(true); }}>Revisar otra tasa documentada</Button>;
}

function pasoAutorizacion(fase?: VistaRep["fase"]) {
  if (fase === "preparada") return { step: 1, totalSteps: 2 };
  if (fase === "emitido") return { step: 2, totalSteps: 2 };
  return undefined;
}

export function SustituirRep(props: Props) {
  const { folio, cerrar } = props;
  const estado = useSustitucion(props);
  const { vista, acepta, setAcepta, error, ocupado, editar } = estado;
  const emitir = vista?.fase === "preparada" && !editar && vista.fiscal?.conciliado !== false;
  const cancelar = vista?.fase === "emitido";
  return <FormDialogShell open busy={ocupado} size={vista?.fiscal ? "xl" : "md"} onOpenChange={open => { if (!open) cerrar(); }}
    icon={Replace} title={"Sustituir " + nombreRep(folio)}
    stepper={pasoAutorizacion(vista?.fase)}
    description="Conserva el cobro y su conciliación bancaria."
    footer={<Botones estado={estado} cerrar={cerrar} emitir={emitir} cancelar={cancelar} />}>
    <div className="space-y-3">
      {ocupado && <p role="status">Verificando el comprobante…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {vista && <Comparacion v={vista} />}
      <Tasa estado={estado} propuestaMcp={props.propuestaMcp} />
      {(emitir || cancelar) && <label className="flex items-start gap-3 text-body-sm">
        <Checkbox checked={acepta} disabled={ocupado} onCheckedChange={v => setAcepta(v === true)} />
        {emitir ? "Validé el cobro, la fecha, el tipo de cambio, el IVA y la vigencia fiscal. Autorizo timbrar el REP sustituto."
          : "Verifiqué ambos UUID y autorizo cancelar el original."}
      </label>}
    </div>
  </FormDialogShell>;
}
