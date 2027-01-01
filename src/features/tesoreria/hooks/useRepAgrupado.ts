import { useEffect, useRef, useState } from "react";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { leerXmlRep, validarArchivosRep } from "../domain/xmlRepAgrupado";
import { ErrorRepAgrupado, solicitarRep, type AbonoRep, type ResultadoRep, type SolicitudRep } from "../services/repAgrupado";

type Paso = SolicitudRep["paso"];

export function useRepAgrupado(movimiento: AbonoRep, manual: boolean) {
  const [sesion] = useState(captureAuthDataScope);
  const [abierto, setAbierto] = useState(false);
  const [ocupado, setOcupado] = useState<Paso | null>(null);
  const [resultado, setResultado] = useState<ResultadoRep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autorizado, autorizar] = useState(false);
  const [cotejado, cotejar] = useState(false);
  const puedeTimbrar = autorizado && (!manual || cotejado);
  const [cantidad, setCantidad] = useState(0);
  const activo = useRef(true);
  const enCurso = useRef(false);
  // Ni los XML ni los nombres de los archivos pasan por la caché de consultas o mutaciones.
  const archivos = useRef<File[]>([]);
  const xmls = useRef<string[]>([]);
  useEffect(() => {
    activo.current = true;
    return () => {
      activo.current = false;
      archivos.current = [];
      xmls.current = [];
    };
  }, []);

  function limpiar() {
    archivos.current = [];
    xmls.current = [];
    setCantidad(0);
    autorizar(false);
    cotejar(false);
    setError(null);
  }

  function cerrar() {
    if (enCurso.current) return;
    limpiar();
    setAbierto(false);
    setResultado(null);
  }

  function seleccionar(lista: File[]) {
    if (enCurso.current || resultado?.estado !== "disponible") return;
    limpiar();
    const problema = validarArchivosRep(lista);
    if (problema) return setError(problema);
    archivos.current = lista;
    setCantidad(lista.length);
  }

  function cambiarArchivos() {
    if (enCurso.current || resultado?.estado !== "previsualizado") return;
    limpiar();
    setResultado({ estado: "disponible", movimiento: movimiento.id, fecha: movimiento.fecha, importe: movimiento.abono });
  }

  function vigente() {
    return activo.current && sesion.isCurrent() && sesion.organizationId === movimiento.organization_id;
  }

  async function preparar(paso: Paso): Promise<SolicitudRep | null> {
    if (paso === "consultar") return { paso };
    if (paso === "timbrar") {
      if (!puedeTimbrar || resultado?.estado !== "previsualizado" || !xmls.current.length) return null;
      return { paso, revision: resultado.revision, xmls: xmls.current, autorizacion: "TIMBRAR REP AGRUPADO", sinPrevios: true };
    }
    if (resultado?.estado !== "disponible" || !archivos.current.length) return null;
    const originales = await leerXmlRep(archivos.current);
    if (!vigente()) return null;
    if (originales) return { paso, xmls: originales };
    limpiar();
    setError("Elige XML distintos, legibles y guardados en UTF-8.");
    return null;
  }

  function informar(paso: Paso, e: unknown) {
    // Después de enviar a timbrar sólo se habilita la consulta del mismo movimiento.
    const corregible = paso === "previsualizar" && e instanceof ErrorRepAgrupado &&
      ["DOCUMENTOS", "DATOS", "VIGENCIA", "CLIENTE"].includes(e.codigo);
    if (!corregible) setResultado(null);
    setError(e instanceof ErrorRepAgrupado ? e.message : "No se pudo confirmar el resultado. Consulta el estado de este abono.");
  }

  async function ejecutar(paso: Paso) {
    if (enCurso.current) return;
    if (!vigente()) return cerrar();
    enCurso.current = true;
    setAbierto(true);
    setOcupado(paso);
    setError(null);
    try {
      const solicitud = await preparar(paso);
      if (!solicitud || !vigente()) return;
      limpiar();
      const respuesta = await solicitarRep(movimiento, solicitud);
      if (!vigente()) return;
      if (respuesta.estado === "previsualizado" && solicitud.paso === "previsualizar") xmls.current = solicitud.xmls;
      setResultado(respuesta);
    } catch (e) {
      if (vigente()) informar(paso, e);
    } finally {
      enCurso.current = false;
      if (activo.current) {
        setOcupado(null);
        if (!vigente()) cerrar();
      }
    }
  }

  return { abierto, ocupado, resultado, autorizado, autorizar, cotejado, cotejar, puedeTimbrar,
    cantidad, error, seleccionar, cambiarArchivos, cerrar, ejecutar };
}
