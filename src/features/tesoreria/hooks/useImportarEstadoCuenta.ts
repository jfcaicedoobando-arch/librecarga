/** La selección prepara una revisión. Sólo la confirmación persiste el archivo. */
import { conciliacion2027 } from "@/lib/conciliacion2027";
import { recibir } from "../services/evidencia";
import { useCallback, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { notifyError, notifyInfo, notifySuccess, notifyWarning } from "@/lib/ui/appFeedback";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import { getErrorMessage } from "@/lib/errors";
import { parseEstadoCuentaBBVA, type MovimientoParseado } from "@/features/tesoreria/domain/import/bbva";
import { firmaRevisionImportacion } from "@/features/tesoreria/domain/import/revisionImportacion";
import { revisarImportacion, type RevisionImportacion } from "@/features/tesoreria/services/revisionImportacion";
import { useImportarMovimientos } from "@/features/tesoreria/hooks";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

export interface ImportacionPendiente extends RevisionImportacion {
  archivo: string;
  original?: File;
  movimientos: MovimientoParseado[];
  sinImporte: number;
}

async function leerArchivoImportable(file: File) {
  const resultado = await parseEstadoCuentaBBVA(file);
  if (resultado.ilegibles.length > 0) {
    const detalle = resultado.ilegibles.slice(0, 3).map((f) => `fila ${f.fila}: ${f.motivo}`).join("; ");
    throw new Error(`No se importó nada: ${resultado.ilegibles.length} filas ilegibles (${detalle}). Corrígelas y vuelve a cargar el archivo.`);
  }
  if (!resultado.movimientos.length) throw new Error("No se encontraron movimientos válidos");
  return resultado;
}

function informarErrorImportacion(error: unknown) {
  const mensaje = getErrorMessage(error);
  const crudo = error && typeof error === "object" && "message" in error ? String(error.message) : mensaje;
  const title = /LC_IMPORTACION_REVISION_CAMBIO/.test(crudo)
    ? "Los datos bancarios cambiaron. Cancela y carga el archivo de nuevo para revisar sus coincidencias."
    : mensaje;
  notifyError(undefined, { title,
    error, method: "PAGES_TESORERIA_TESORERIACONCILIACION_3" });
  reportCaughtError(error, { feature: "tesoreria", op: "importar_movimientos_bbva" });
}

function revisionVigente(revision: ImportacionPendiente | null, cuentaId: string, piloto: boolean | null): revision is ImportacionPendiente {
  return !!revision && revision.cuenta.id === cuentaId && piloto !== null && Boolean(revision.original) === piloto;
}

export function useImportarEstadoCuenta(
  cuentaId: string,
  piloto: boolean | null = conciliacion2027,
  alRecibirPeriodo?: (mes: string) => void,
) {
  const importar = useImportarMovimientos();
  const [recibido,setRecibido]=useState<{mes:string;cuenta:string;revision:number}>();
  const fileRef = useRef<HTMLInputElement>(null);
  const solicitudRef = useRef(0);
  const confirmandoRef = useRef(false);
  const [procesando, setProcesando] = useState(false);
  const [revision, setRevision] = useState<ImportacionPendiente | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const invalidarSolicitud = useCallback(() => { solicitudRef.current++; }, []);

  useLayoutEffect(() => {
    invalidarSolicitud();
    confirmandoRef.current = false;
    setRevision(null);
    setProcesando(false);
    setConfirmando(false);
    return invalidarSolicitud;
  }, [cuentaId, invalidarSolicitud, piloto]);

  const cancelarRevision = () => {
    if (confirmandoRef.current) return;
    invalidarSolicitud();
    setRevision(null);
    setProcesando(false);
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (piloto === null || !file || !cuentaId || confirmandoRef.current) {
      if (!cuentaId) notifyError(undefined, { title: "Selecciona una cuenta primero", method: "PAGES_TESORERIA_TESORERIACONCILIACION_1" });
      return;
    }
    const solicitud = ++solicitudRef.current;
    e.target.value = "";
    setProcesando(true);
    setRevision(null);
    try {
      notifyInfo(undefined, { title: "Leyendo el archivo para revisión." });
      const resultado = await leerArchivoImportable(file);
      if (solicitud !== solicitudRef.current) return;
      const lectura = await revisarImportacion(cuentaId, resultado.movimientos);
      if (solicitud !== solicitudRef.current) return;
      setRevision({ ...lectura, archivo: file.name, original: piloto ? file : undefined, movimientos: resultado.movimientos, sinImporte: resultado.sinImporte });
    } catch (error) {
      if (solicitud === solicitudRef.current) informarErrorImportacion(error);
    } finally {
      if (solicitud === solicitudRef.current) setProcesando(false);
    }
  };

  async function recibirEvidencia(revision:ImportacionPendiente,solicitud:number,scope:ReturnType<typeof captureAuthOperationScope>){
        const r=await recibir(cuentaId,revision.cuenta.moneda,revision.original,revision.movimientos);
        if (solicitud===solicitudRef.current && scope.isCurrent()){
          const mes = revision.resumen.desde.slice(0, 7);
          setRecibido({ mes, cuenta: cuentaId, revision: solicitud });
          alRecibirPeriodo?.(mes);
          notifySuccess(undefined,{ title: `Evidencia recibida · ${r.nuevas} nuevas · ${r.repetidas} repetidas. Saldos intactos.` });
          setRevision(null);
        }
  }
  const confirmarRevision = async () => {
    if (!revisionVigente(revision, cuentaId, piloto) || confirmandoRef.current || importar.isPending) return;
    const solicitud = solicitudRef.current;
    const scope = captureAuthOperationScope();
    confirmandoRef.current = true;
    setConfirmando(true);
    try {
      if (piloto) {
        await recibirEvidencia(revision,solicitud,scope);
        return;
      }
      const actual = await revisarImportacion(cuentaId, revision.movimientos);
      if (solicitud !== solicitudRef.current || !scope.isCurrent()) return;
      if (actual.cuenta.moneda !== revision.cuenta.moneda
        || firmaRevisionImportacion(actual.resumen) !== firmaRevisionImportacion(revision.resumen)) {
        setRevision({ ...revision, ...actual });
        notifyWarning(undefined, { title: "Los datos bancarios cambiaron. Revisa el resumen actualizado y vuelve a confirmar." });
        return;
      }
      const res = await importar.mutateAsync({ cuentaId, movimientos: revision.movimientos, revision: actual.resumen.filas });
      const omitidas = revision.sinImporte > 0 ? ` · ${revision.sinImporte} filas sin importe omitidas` : "";
      notifySuccess(undefined, { title: `Importados ${res.nuevos} nuevos / ${res.duplicados} duplicados ignorados / ${res.vinculados ?? 0} vinculados${omitidas}` });
      if (solicitud === solicitudRef.current) setRevision(null);
    } catch (error) { if (solicitud === solicitudRef.current) informarErrorImportacion(error); }
    finally {
      if (solicitud === solicitudRef.current) {
        confirmandoRef.current = false;
        setConfirmando(false);
      }
    }
  };

  return { recibido, fileRef, handleFile, revision, cancelarRevision, confirmarRevision,
    importando: procesando || confirmando || importar.isPending, confirmando };
}
