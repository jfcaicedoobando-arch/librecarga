import { useId, useState } from "react";
import { useDescargaAviso, useGuardarAviso } from "../hooks/useAvisosCobro";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { usePermissions } from "@/hooks/shared/usePermissions";
import type { useExpedienteCobro } from "../hooks/useExpedienteCobro";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { coincideReparto, type Expediente, type PartidaCobro } from "../services/expedienteCobro";
import type { Linea } from "../domain/evidencia";

function Anteriores({ datos, linea }: { datos: Expediente; linea: string }) {
  const { role } = usePermissions();
  const descarga = useDescargaAviso(linea);
  return (
    <div className="space-y-2">
      {!datos.correcciones.length && datos.historial.length > 0 && !datos.vigente &&
        <p>El último desglose ya no coincide con el PDF o los cobros vigentes. Revisa el historial.</p>}
      {!datos.historial.length && <p>Sin avisos registrados para esta línea.</p>}
      {datos.correcciones.length > 0 && <p>Los avisos originales conservan el reparto previo a la corrección.</p>}
      {datos.correcciones.map(c => (
        <details key={c.fecha} className="rounded-md border p-2">
          <summary className="cursor-pointer break-words">
            Corrección de {c.folio} · {formatFechaHoraTexto(c.fecha)}
          </summary>
          <p>Lote {formatoImporteRevision(c.antes, c.moneda)} → {formatoImporteRevision(c.despues, c.moneda)}</p>
          <p>Cargo neutralizado {formatoImporteRevision(c.ajuste, c.moneda)} · Saldo al corregir {formatoImporteRevision(c.diferencia, c.moneda)}</p>
          <p className="break-words">{c.tratamiento === "nc" ? "Bonificación propuesta" : "Saldo conservado"} · {c.motivo}</p>
          <p className="break-all text-muted-foreground">Autor {c.autor}</p>
        </details>
      ))}
      {datos.historial.map(h => (
        <details className="rounded-md border p-2" key={h.id}>
          <summary className="cursor-pointer break-words">
            PDF v{h.version} · {formatFechaHoraTexto(h.creado)} · {h.partidas.length} {h.partidas.length === 1 ? "movimiento" : "movimientos"}
            {h.version !== datos.version && " · Versión anterior"}
            {h.retirada && " · Otra línea retirada del estado"}
          </summary>
          <p className="break-words">{h.motivo}</p>
          <p className="break-all text-muted-foreground">Referencia {h.referencia || "sin informar"} · Autor {h.autor}</p>
          <ul className="space-y-1">
            {h.desglose.map(f => (
              <li key={f.pago} className="break-words">
                {hasRouteAccess(role, `/facturacion/${f.factura}`)
                  ? <Link to={`/facturacion/${f.factura}`} className="underline">{f.folio}</Link> : f.folio}
                {" · "}{formatoImporteRevision(f.monto, f.moneda)}
                {f.uuid ? ` · CFDI ${f.uuid}` : " · Revisar CFDI"}{f.rep && ` · REP ${f.rep}`}
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" size="sm" disabled={descarga.isPending}
            onClick={() => descarga.mutate(h.id)}>Descargar aviso</Button>
        </details>
      ))}
      {descarga.isError && <p role="alert">No se pudo descargar el aviso.</p>}
    </div>
  );
}

interface Props {
  panel: ReturnType<typeof useExpedienteCobro>;
  linea: Linea;
  partidas?: PartidaCobro[];
  motivo?: string;
}
function Captura({ panel, linea, partidas, motivo }: Required<Props>) {
  const id = useId();
  const [pdf, seleccionar] = useState<File>();
  const [aceptado, confirmar] = useState(false);
  const guardar = useGuardarAviso(() => confirmar(false));
  const datos = panel.consulta.data;
  const version = datos?.version;
  if (!version) return <p>El expediente requiere un estado PDF verificado.</p>;
  if (!partidas.length) return <p>Selecciona los cobros existentes en el auxiliar para documentar su distribución.</p>;
  const valido = pdf && aceptado && motivo.trim().length >= 8 && motivo.trim().length <= 500;
  return (
    <div className="space-y-2">
      {coincideReparto(datos, partidas) && <p role="status">Reparto documentado en el PDF vigente.</p>}
      <Label htmlFor={id}>Aviso y desglose del cliente en un PDF de hasta 4 MB</Label>
      <Input id={id} type="file" accept="application/pdf" disabled={guardar.isPending}
        onChange={e => { seleccionar(e.target.files?.[0]); confirmar(false); guardar.reset(); }} />
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 size-4" checked={aceptado} onChange={e => confirmar(e.target.checked)} />
        Cotejé el ordenante, la referencia y el reparto por factura con el aviso.
      </label>
      <p className="text-muted-foreground">Se conserva la justificación de arriba (8 a 500 caracteres). El aviso no aplica cobros.</p>
      <Button type="button" size="sm" variant="outline" loading={guardar.isPending} disabled={!valido || guardar.isPending}
        onClick={() => pdf && guardar.mutate({ linea: linea.id, versionLinea: linea.versionLinea, version, pdf, partidas, motivo })}>
        Guardar expediente
      </Button>
      {guardar.isError && <p role="alert">No se guardó el expediente. Revisa el PDF, el periodo y los movimientos elegidos.</p>}
    </div>
  );
}

export function ExpedienteCobro({ panel, linea, partidas, motivo = "" }: Props) {
  const q = panel.consulta;
  const id = useId();
  return (
    <div className="space-y-2 rounded-md border p-3">
      <Button type="button" variant="outline" size="sm" aria-expanded={panel.abierto} aria-controls={id}
        onClick={() => panel.abrir(!panel.abierto)}>Expediente del depósito</Button>
      <div id={id} hidden={!panel.abierto} className="space-y-3">
        {q.isLoading && <p role="status">Consultando expediente…</p>}
        {q.isError && <Button type="button" variant="outline" onClick={() => void q.refetch()}>Reintentar consulta</Button>}
        {q.isSuccess && <Anteriores datos={q.data} linea={linea.id} />}
        {q.isSuccess && partidas && <Captura key={JSON.stringify([partidas, motivo, q.data.version])}
          linea={linea} panel={panel} partidas={partidas} motivo={motivo} />}
      </div>
    </div>
  );
}
