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
import { Textarea } from "@/components/ui/textarea";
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
        <details key={c.fecha} className="border-t py-2">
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
        <details className="border-t py-2" key={h.id}>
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
                  ? <Link to={`/facturacion/${f.factura}?tab=cobros#cobro-${f.pago}`} className="underline">{f.folio}</Link> : f.folio}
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
  anotar?: (nota: string) => void;
}
function pdfInvalido(pdf: File | undefined) {
  return !!pdf && (!pdf.size || pdf.size > 4194304 || pdf.type !== "application/pdf");
}

function Captura({ panel, linea, partidas, motivo, anotar }: Required<Props>) {
  const id = useId();
  const [pdf, seleccionar] = useState<File>();
  const [cotejado, confirmar] = useState<string | null>(null);
  const aceptado = cotejado === motivo;
  const guardar = useGuardarAviso(() => confirmar(null));
  const datos = panel.consulta.data;
  const version = datos?.version;
  if (!version) return <p>El expediente requiere un estado PDF verificado.</p>;
  if (!partidas.length) return <p>Selecciona los cobros existentes en el auxiliar para documentar su distribución.</p>;
  const invalido = pdfInvalido(pdf);
  const notaValida = motivo.trim().length >= 8 && motivo.trim().length <= 500;
  const valido = pdf && !invalido && aceptado && notaValida;
  return (
    <div className="lc-editor space-y-2">
      {coincideReparto(datos, partidas) && <p role="status">Reparto documentado en el PDF vigente.</p>}
      <Label htmlFor={id}>Aviso y desglose del cliente en un PDF de hasta 4 MB</Label>
      <div className="relative flex min-h-11 w-full min-w-0 items-center gap-3 rounded-md border border-input bg-background px-3 py-2 focus-within:ring-2 focus-within:ring-ring">
        <span className="shrink-0 font-medium text-primary">{pdf ? "Cambiar PDF" : "Elegir PDF"}</span>
        <span id={id + "-archivo"} className="min-w-0 truncate text-muted-foreground" aria-live="polite">{pdf?.name || "Sin archivo seleccionado"}</span>
        <Input id={id} type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" accept="application/pdf"
          aria-describedby={id + "-archivo"} disabled={guardar.isPending} aria-invalid={!!invalido}
          onChange={e => { seleccionar(e.target.files?.[0]); confirmar(null); guardar.reset(); }} />
      </div>
      {invalido && <p role="alert">Selecciona un PDF válido de hasta 4 MB.</p>}
      <Label htmlFor={id + "-nota"}>Justificación del aviso y del reparto</Label>
      <Textarea id={id + "-nota"} value={motivo} maxLength={500} rows={2} disabled={guardar.isPending}
        onChange={e => { confirmar(null); anotar(e.target.value); }} />
      {!notaValida && <p role="status">Completa la justificación con 8 a 500 caracteres.</p>}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 size-4" checked={aceptado} onChange={e => confirmar(e.target.checked ? motivo : null)} />
        Cotejé el ordenante, la referencia y el reparto por factura con el aviso.
      </label>
      <p className="text-muted-foreground">Guardar el aviso no aplica cobros.</p>
      <Button type="button" size="sm" variant="outline" loading={guardar.isPending} disabled={!valido || guardar.isPending}
        onClick={() => pdf && guardar.mutate({ linea: linea.id, versionLinea: linea.versionLinea, version, pdf, partidas, motivo })}>
        Guardar expediente
      </Button>
      {guardar.isError && <p role="alert">No se guardó el expediente. Revisa el PDF, el periodo y los movimientos elegidos.</p>}
    </div>
  );
}

export function ExpedienteCobro({ panel, linea, partidas, motivo = "", anotar }: Props) {
  const q = panel.consulta;
  const id = useId();
  return (
    <div className="lc-section space-y-2">
      <Button type="button" variant="outline" size="sm" aria-expanded={panel.abierto} aria-controls={id}
        onClick={() => panel.abrir(!panel.abierto)}>Expediente del depósito</Button>
      <div id={id} hidden={!panel.abierto} className="space-y-3">
        {q.isLoading && <p role="status">Consultando expediente…</p>}
        {q.isError && <Button type="button" variant="outline" onClick={() => void q.refetch()}>Reintentar consulta</Button>}
        {q.isSuccess && <Anteriores datos={q.data} linea={linea.id} />}
        {q.isSuccess && partidas && anotar && <Captura key={JSON.stringify([partidas.map(p => [p.movimiento, p.importe]), linea.versionLinea, q.data.version])}
          linea={linea} panel={panel} partidas={partidas} motivo={motivo} anotar={anotar} />}
      </div>
    </div>
  );
}
