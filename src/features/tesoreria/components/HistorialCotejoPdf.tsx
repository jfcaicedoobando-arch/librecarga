import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatFechaHora } from "@/lib/formatters";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { describirCotejo } from "../domain/revisionPdf";
import { consultarHistorialPdf } from "../services/estadoPdf";

type Historial = Awaited<ReturnType<typeof consultarHistorialPdf>>;

export function HistorialCotejoPdf({ cuenta, id }: { cuenta: string; id: string }) {
  const [datos, ver] = useState<Historial>();
  const [ocupado, esperar] = useState(false);
  const [error, fallo] = useState(false);
  async function obtener() {
    if (datos) { ver(undefined); return; }
    const sesion = captureAuthDataScope();
    esperar(true);
    fallo(false);
    try {
      const historial = await consultarHistorialPdf(cuenta, id);
      if (sesion.isCurrent()) ver(historial);
    } catch {
      if (sesion.isCurrent()) fallo(true);
    } finally {
      if (sesion.isCurrent()) esperar(false);
    }
  }
  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={ocupado} aria-expanded={!!datos}
        onClick={() => void obtener()}>{datos ? "Ocultar historial del cotejo" : "Ver historial del cotejo"}</Button>
      {error && <p role="alert" className="text-body-sm text-destructive">No se pudo consultar el historial. Actualiza la lista y revisa tus permisos.</p>}
      {datos?.length === 0 && <p>No hay cotejos registrados para este PDF.</p>}
      {datos && datos.length > 0 && <ol className="space-y-2" aria-label="Historial del cotejo">
        {datos.map(({ version, autor, fecha, evaluacion, confirmada, motivo }) => (
          <li key={version} className="break-words rounded-md border p-2">
            <p className="font-medium">Versión {version} · {confirmada ? "Confirmada" : "Borrador"} · {formatFechaHora(fecha)}</p>
            <p>{describirCotejo(evaluacion)}</p>
            {evaluacion.modeloReportado !== null && <p>{evaluacion.modeloReportado
              ? "El proveedor informó el modelo usado." : "No se recibió identificación del modelo usado."}</p>}
            {motivo && <p>Motivo de la excepción · {motivo}</p>}
            <details><summary>Responsable y huellas de la versión</summary>
              <p>Usuario · {autor}</p><p>Original · {evaluacion.soporte}</p>
              {evaluacion.inicial && <p>Lectura inicial · {evaluacion.inicial}</p>}
              <p>Lectura de esta versión · {evaluacion.lectura}</p>
            </details>
          </li>
        ))}
      </ol>}
    </>
  );
}
