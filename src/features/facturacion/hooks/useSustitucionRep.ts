import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { permisoDesactualizado } from "../components/detalle/presentacionSustitucionRep";
import { getErrorMessage } from "@/lib/errors";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { invalidarTrasRep } from "./invalidarRep";
import { claveEstadosRep } from "./useEstadosRep";
import type { EstadoRepAbierto } from "../services/estadosRep";
import { solicitarSustitucion, BloqueoFiscalRep, TasaPendienteRep, type AccionSustitucion, type SoporteRep, type VistaRep } from "../services/sustitucionRep";
import { avisarErrorSustitucion, avisarSustitucion } from "../components/detalle/avisosSustitucionRep";

export interface DatosSustitucion {
  id: string;
  uuid: string;
  factura?: string;
  propuestaMcp?: string;
  folio: string;
  seguimiento?: EstadoRepAbierto;
  alFinalizar?: () => void;
}

export function useSustitucionRep({ id, uuid, folio, factura, propuestaMcp, alFinalizar, seguimiento }: DatosSustitucion) {
  const qc = useQueryClient();
  // Vista, autorización y respuesta deben pertenecer a la misma sesión del diálogo.
  const [scope] = useState(captureAuthOperationScope);
  const vigente = useSyncExternalStore(subscribeSessionCacheGeneration, scope.isCurrent, scope.isCurrent);
  const [vista, setVista] = useState<VistaRep>();
  const [ultimaConsultaSat, setUltimaConsultaSat] = useState<string>();
  const [acepta, setAcepta] = useState(false);
  const [fallo, setError] = useState("");
  const [motivo, setMotivo] = useState<BloqueoFiscalRep["detalle"]>();
  const [editar, setEditar] = useState(false);
  const registrarFallo = useCallback((e: unknown) => {
    setError(getErrorMessage(e));
    setMotivo(e instanceof BloqueoFiscalRep ? e.detalle : undefined);
    setEditar(e instanceof TasaPendienteRep && !propuestaMcp);
  }, [propuestaMcp]);
  const error = fallo || (permisoDesactualizado(vista, seguimiento)
    ? "Cambió el estado de la sustitución. Actualiza el estado antes de continuar." : "");
  const [ocupado, setOcupado] = useState(true);
  const [accionActual, setAccionActual] = useState<AccionSustitucion>("vista");

  const [soporte, setSoporte] = useState<SoporteRep>();
  const pendiente = useRef(false);
  const abierto = useRef(true);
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
    if (v.vigenciaSat?.consultadoEl && v.vigenciaSat.estado !== "No verificable") {
      setUltimaConsultaSat(v.vigenciaSat.consultadoEl);
    }
    setVista(v);
    setMotivo(undefined);
  }, []);
  const ejecutar = useCallback(async (accion: AccionSustitucion, anterior?: VistaRep, respaldo?: SoporteRep) => {
    if (pendiente.current || !scope.isCurrent()) return;
    pendiente.current = true;
    setAccionActual(accion);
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
      setSoporte(accion === "vista" ? respaldo : undefined);
      finalizada = resultado.fase === "finalizada";
      const sinCambio = accion === "consultar" && anterior?.fase === resultado.fase;
      if (accion !== "vista" && !sinCambio) avisarSustitucion(id, folio, resultado, abierto.current);
      if (finalizada) {
        alFinalizar?.();
        invalidarTrasRep(qc, factura);
      }
    } catch (e) {
      if (!scope.isCurrent()) return;
      if (accion !== "vista") avisarErrorSustitucion(id, accion, e);
      registrarFallo(e);
      // Conservar ambos UUID para revisión, nunca la autorización anterior.
      setVista(previa => previa?.sustituto ? previa : undefined);
    } finally {
      pendiente.current = false;
      setOcupado(false);
      refrescarHistorial(accion, finalizada);
    }
  }, [id, uuid, folio, qc, factura, propuestaMcp, alFinalizar, cotejar, scope, refrescarHistorial, registrarFallo]);
  useEffect(() => {
    if (!scope.isCurrent()) return;
    abierto.current = true;
    let activo = true;
    void solicitarSustitucion(id, uuid, "vista", undefined, { propuestaMcp })
      .then(datos => { if (activo && scope.isCurrent()) cotejar(datos); })
      .catch(e => { if (activo && scope.isCurrent()) registrarFallo(e); })
      .finally(() => { if (activo) setOcupado(false); });
    return () => { activo = false; abierto.current = false; };
  }, [id, uuid, propuestaMcp, cotejar, scope, registrarFallo]);
  const consultar = !!error || ["emitiendo", "cancelando"].includes(vista?.fase ?? "");
  const actualizarSat = () => void ejecutar("vista", undefined, soporte);
  // Reintentar una lectura fallida nunca debe ejecutar la recuperación del timbre o del acuse.
  const actualizarEstado = fallo && accionActual === "vista" ? actualizarSat : () => void ejecutar("consultar", error ? undefined : vista);
  return { vigente, vista, acepta, setAcepta, error, motivo, ocupado, ejecutar, consultar, editar, setEditar, soporte,
    accionActual, actualizarEstado, actualizarSat, ultimaConsultaSat };
}
