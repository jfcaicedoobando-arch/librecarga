import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Replace } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { foliosRep, nombreRep } from "./nombreRep";
import { getErrorMessage } from "@/lib/errors";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { invalidarTrasRep } from "../../hooks/invalidarRep";
import { claveEstadosRep } from "../../hooks/useEstadosRep";
import type { EstadoRepAbierto } from "../../services/estadosRep";
import { solicitarSustitucion, TasaPendienteRep, type AccionSustitucion, type SoporteRep, type VistaRep } from "../../services/sustitucionRep";
import { CapturaTasaRep } from "./RevisionFiscalRep";
import { ComparacionRep, IdentificadoresRep } from "./ResumenSustitucionRep";
import { avisarErrorSustitucion, avisarSustitucion } from "./avisosSustitucionRep";

interface Props {
  id: string;
  uuid: string;
  factura?: string;
  propuestaMcp?: string;
  folio: string;
  seguimiento?: EstadoRepAbierto;
  cerrar: () => void;
  alFinalizar?: () => void;
}

// Al volver a la pestaña, la lista puede haber avanzado en otra sesión.
function permisoDesactualizado(vista?: VistaRep, seguimiento?: EstadoRepAbierto) {
  if (!seguimiento) return false;
  return vista?.fase === "preparada" || (vista?.fase === "emitido"
    && (seguimiento.fase === "cancelando" || seguimiento.fase === "rechazada"));
}

function useSustitucion({ id, uuid, folio, factura, propuestaMcp, alFinalizar, seguimiento }: Props) {
  const qc = useQueryClient();
  // Vista, autorización y respuesta deben pertenecer a la misma sesión del diálogo.
  const [scope] = useState(captureAuthOperationScope);
  const vigente = useSyncExternalStore(subscribeSessionCacheGeneration, scope.isCurrent, scope.isCurrent);
  const [vista, setVista] = useState<VistaRep>();
  const [acepta, setAcepta] = useState(false);
  const [fallo, setError] = useState("");
  const error = fallo || (permisoDesactualizado(vista, seguimiento)
    ? "Cambió el estado de la sustitución. Actualiza el estado antes de continuar." : "");
  const [ocupado, setOcupado] = useState(true);
  const [editar, setEditar] = useState(false);
  const [soporte, setSoporte] = useState<SoporteRep>();
  const pendiente = useRef(false);
  const timbradoEnviado = useRef(!!seguimiento);
  const cancelacionEnviada = useRef(seguimiento?.fase === "cancelando");
  const refrescarHistorial = useCallback((accion: AccionSustitucion, finalizada: boolean) => {
    if (scope.isCurrent() && accion !== "vista" && factura && !finalizada) {
      void qc.invalidateQueries({ queryKey: claveEstadosRep(factura) });
    }
  }, [scope, factura, qc]);
  const cotejar = useCallback((v: VistaRep) => {
    if (timbradoEnviado.current && v.fase === "preparada") {
      throw new Error("Ya se pidió el timbrado. Verifica el intento con Contabilidad. No vuelvas a timbrar.");
    }
    if (v.fase === "emitiendo" || v.sustituto) timbradoEnviado.current = true;
    if (cancelacionEnviada.current && !["cancelando", "rechazada", "finalizada"].includes(v.fase)) {
      throw new Error("No se confirmó el estado de la cancelación. Revisa ambos UUID con Contabilidad.");
    }
    if (v.fase === "cancelando") cancelacionEnviada.current = true;
    setVista(v);
  }, []);
  const ejecutar = useCallback(async (accion: AccionSustitucion, anterior?: VistaRep, respaldo?: SoporteRep) => {
    if (pendiente.current || !scope.isCurrent()) return;
    pendiente.current = true;
    setOcupado(true);
    setAcepta(false);
    if (accion === "timbrar") timbradoEnviado.current = true;
    if (accion === "cancelar") cancelacionEnviada.current = true;
    let finalizada = false;
    try {
      const resultado = await solicitarSustitucion(id, uuid, accion, anterior, { propuestaMcp, soporte: respaldo });
      if (!scope.isCurrent()) return;
      cotejar(resultado);
      setError("");
      setEditar(false);
      setSoporte(respaldo);
      finalizada = resultado.fase === "finalizada";
      if (accion !== "vista") avisarSustitucion(id, folio, resultado);
      if (finalizada) {
        alFinalizar?.();
        invalidarTrasRep(qc, factura);
      }
    } catch (e) {
      if (!scope.isCurrent()) return;
      if (accion !== "vista") avisarErrorSustitucion(id, accion, e);
      setError(getErrorMessage(e));
      setEditar(e instanceof TasaPendienteRep && !propuestaMcp);
      // Conservar ambos UUID para revisión, nunca la autorización anterior.
      setVista(previa => previa?.sustituto ? previa : undefined);
    } finally {
      pendiente.current = false;
      setOcupado(false);
      refrescarHistorial(accion, finalizada);
    }
  }, [id, uuid, folio, qc, factura, propuestaMcp, alFinalizar, cotejar, scope, refrescarHistorial]);
  useEffect(() => {
    if (!scope.isCurrent()) return;
    let activo = true;
    void solicitarSustitucion(id, uuid, "vista", undefined, { propuestaMcp })
      .then(datos => { if (activo && scope.isCurrent()) cotejar(datos); })
      .catch(e => { if (activo && scope.isCurrent()) { setError(getErrorMessage(e)); setEditar(e instanceof TasaPendienteRep && !propuestaMcp); } })
      .finally(() => { if (activo) setOcupado(false); });
    return () => { activo = false; };
  }, [id, uuid, propuestaMcp, cotejar, scope]);
  const consultar = !!error || ["emitiendo", "cancelando"].includes(vista?.fase ?? "");
  return { vigente, vista, acepta, setAcepta, error, ocupado, ejecutar, consultar, editar, setEditar, soporte };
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

function encabezado({ folio, seguimiento }: Props, { error, vista }: ReturnType<typeof useSustitucion>) {
  const enCurso = seguimiento || vista?.sustituto || vista?.fase === "emitiendo";
  const nuevo = vista?.sustituto ? seguimiento?.folio : null;
  const titulo = enCurso ? "Seguimiento · " + foliosRep(folio, nuevo) : "Sustituir " + nombreRep(folio);
  const descripcion = error && enCurso ? "Actualiza el estado sin repetir la solicitud."
    : vista?.fase === "cancelando" ? "Cancelación en trámite · Acuse pendiente"
    : vista?.fase === "emitido" ? "Sustituto timbrado · Cancelación del original por solicitar"
    : "Conserva el cobro y su conciliación bancaria.";
  return { titulo, descripcion, nuevo };
}

function autorizacion({ error, vista, editar }: ReturnType<typeof useSustitucion>) {
  const emitir = !error && vista?.fase === "preparada" && !editar && vista.fiscal?.conciliado !== false;
  const cancelar = !error && vista?.fase === "emitido";
  return { emitir, cancelar };
}

export function SustituirRep(props: Props) {
  const { folio, cerrar } = props;
  const estado = useSustitucion(props);
  if (!estado.vigente) return <FormDialogShell open icon={Replace} title="Revisión interrumpida"
    onOpenChange={open => { if (!open) cerrar(); }}
    footer={<Button type="button" onClick={cerrar}>Cerrar</Button>}>
    <p role="alert">Cambió la sesión o la organización. Vuelve a abrir el cobro y consulta el estado antes de continuar.</p>
  </FormDialogShell>;
  const { vista, acepta, setAcepta, error, ocupado } = estado;
  const { titulo, descripcion, nuevo } = encabezado(props, estado);
  const { emitir, cancelar } = autorizacion(estado);
  const size = vista?.comparativoMxn ? "4xl" : vista?.fiscal ? "xl" : "md";
  return <FormDialogShell open busy={ocupado} size={size} onOpenChange={open => { if (!open) cerrar(); }}
    icon={Replace} title={<span className="wrap-anywhere">{titulo}</span>}
    stepper={error ? undefined : pasoAutorizacion(vista?.fase)}
    description={descripcion}
    footer={<Botones estado={estado} cerrar={cerrar} emitir={emitir} cancelar={cancelar} />}>
    <div className="space-y-3">
      {ocupado && <p role="status">Verificando el comprobante…</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {vista && !error && <ComparacionRep v={vista} />}
      {vista && <IdentificadoresRep v={vista} folio={folio} nuevo={nuevo} />}
      <Tasa estado={estado} propuestaMcp={props.propuestaMcp} />
      {(emitir || cancelar) && <label className="flex items-start gap-3 text-body-sm">
        <Checkbox checked={acepta} disabled={ocupado} onCheckedChange={v => setAcepta(v === true)} />
        {emitir ? "Validé el cobro, la fecha, el tipo de cambio, el IVA y la vigencia fiscal. Autorizo timbrar el REP sustituto."
          : "Verifiqué ambos UUID y autorizo cancelar el original."}
      </label>}
    </div>
  </FormDialogShell>;
}
