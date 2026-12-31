import { useId, useState } from "react";
import { useDescargaAviso, useGuardarAviso } from "../hooks/useAvisosCobro";
import { formatDate, formatFechaHoraTexto } from "@/lib/formatters";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { usePermissions } from "@/hooks/shared/usePermissions";
import type { useExpedienteCobro } from "../hooks/useExpedienteCobro";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatoImporteRevision } from "../domain/import/importesRevision";
import { esSoporteRep, MARCA_REP } from "../domain/soporteRep";
import { coincideReparto, type Expediente, type PartidaCobro } from "../services/expedienteCobro";
import type { Linea } from "../domain/evidencia";

function Anteriores({ datos, linea }: { datos: Expediente; linea: string }) {
  const { role } = usePermissions();
  const descarga = useDescargaAviso(linea);
  return (
    <div className="space-y-2">
      {!datos.correcciones.length && datos.historial.length > 0 && !datos.vigente &&
        <p>El último desglose ya no coincide con el PDF o los cobros vigentes. Revisa el historial.</p>}
      {!datos.historial.length && <p>Sin avisos ni otros soportes registrados para esta línea.</p>}
      {datos.correcciones.length > 0 && <p>Los soportes originales conservan el reparto previo a la corrección.</p>}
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
            {esSoporteRep(h.motivo) ? "Extracto bancario y REP" : "Aviso del cliente"} ·{" "}
            PDF v{h.version} · {formatFechaHoraTexto(h.creado)} · {h.partidas.length} {h.partidas.length === 1 ? "movimiento" : "movimientos"}
            {h.version !== datos.version && " · Versión anterior"}
            {h.retirada && " · Otra línea retirada del estado"}
          </summary>
          <p className="break-words">{esSoporteRep(h.motivo) ? h.motivo.slice(MARCA_REP.length) : h.motivo}</p>
          <p className="break-all text-muted-foreground">Referencia {h.referencia || "sin informar"} · Autor {h.autor}</p>
          <ul className="space-y-1">
            {h.desglose.map(f => (
              <li key={f.pago} className="break-words">
                {hasRouteAccess(role, `/facturacion/${f.factura}`)
                  ? <Link to={`/facturacion/${f.factura}?tab=cobros#cobro-${f.pago}`} className="underline">{f.folio}</Link> : f.folio}
                {" · "}{formatoImporteRevision(f.monto, f.moneda)}
                {f.fecha && esSoporteRep(h.motivo) && " · Pago " + formatDate(f.fecha)}
                {f.uuid ? ` · CFDI ${f.uuid}` : " · Revisar CFDI"}{f.rep && ` · REP ${f.rep}`}
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" size="sm" disabled={descarga.isPending}
            onClick={() => descarga.mutate(h.id)}>{esSoporteRep(h.motivo) ? "Descargar extracto y REP" : "Descargar aviso"}</Button>
        </details>
      ))}
      {descarga.isError && <p role="alert">No se pudo descargar el soporte.</p>}
    </div>
  );
}

interface Props {
  panel: ReturnType<typeof useExpedienteCobro>;
  linea: Linea;
  partidas?: PartidaCobro[];
  extracto?: string;
  soloExtracto?: boolean;
  motivo?: string;
  anotar?: (nota: string) => void;
}
function validarSoporte(pdf: File | undefined, motivo: string, limite: number, cotejado: string | null) {
  const invalido = !!pdf && (!pdf.size || pdf.size > 4194304 || pdf.type !== "application/pdf");
  const notaValida = motivo.trim().length >= 8 && motivo.trim().length <= limite;
  return { invalido, notaValida, valido: !!pdf && !invalido && cotejado === motivo && notaValida };
}

const aviso = {
  archivo: "Aviso y desglose del cliente en un PDF de hasta 4 MB",
  nota: "Justificación del aviso y del reparto",
  cotejo: "Cotejé el ordenante, la referencia y el reparto por factura con el aviso.",
  limite: 500,
};
const respaldoRep = {
  archivo: "Extracto bancario y desglose por factura de los REP timbrados en un PDF de hasta 4 MB",
  nota: "Justificación del reparto con extracto y REP",
  cotejo: "Cotejé el ordenante y la referencia del extracto. Cada pago está a dos días naturales o menos del depósito y los REP timbrados suman el abono al centavo.",
  limite: 500 - MARCA_REP.length,
};

function Captura({ panel, ...props }: Required<Props>) {
  const datos = panel.consulta.data;
  if (!datos?.version) return <p>El expediente requiere un estado PDF verificado.</p>;
  if (!props.partidas.length) return <p>Selecciona los cobros existentes en el auxiliar para documentar su distribución.</p>;
  if (props.soloExtracto && !props.extracto) return <p role="status">Para combinar fechas, selecciona cobros completos con REP timbrados
    hasta dos días naturales antes o después del depósito. La suma debe coincidir al centavo.</p>;
  const documentado = coincideReparto(datos, props.partidas)
    && (!props.soloExtracto || esSoporteRep(datos.historial[0].motivo));
  return <>
    {documentado && <p role="status">Reparto documentado en el PDF vigente.</p>}
    {props.soloExtracto && <p>Las fechas difieren. Usa el extracto bancario y los REP con sus fechas originales.</p>}
    <FormularioSoporte {...props} version={datos.version} />
  </>;
}

function FormularioSoporte({ version, linea, partidas, motivo, anotar, extracto, soloExtracto }:
  Omit<Required<Props>, "panel"> & { version: number }) {
  const id = useId();
  const [conRep, elegir] = useState(soloExtracto);
  const tipo = conRep ? respaldoRep : aviso;
  const [pdf, seleccionar] = useState<File>();
  const [cotejado, confirmar] = useState<string | null>(null);
  if (cotejado !== null && cotejado !== motivo) confirmar(null);
  const guardar = useGuardarAviso(() => confirmar(null));
  function cambiarModo(valor: boolean) {
    elegir(valor);
    seleccionar(undefined);
    confirmar(null);
    guardar.reset();
  }
  const { invalido, notaValida, valido } = validarSoporte(pdf, motivo, tipo.limite, cotejado);
  function guardarPdf() {
    if (!version || !pdf || !valido || guardar.isPending) return;
    guardar.mutate({ linea: linea.id, versionLinea: linea.versionLinea, version, pdf, partidas, motivo, ...(conRep && { extracto }) });
  }
  return (
    <div className="lc-editor space-y-2">
      {extracto.trim() && !soloExtracto && <fieldset disabled={guardar.isPending} className="space-y-1">
        <legend className="font-medium">Soporte del depósito</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name={id} checked={!conRep} onChange={() => cambiarModo(false)} /> Aviso del cliente
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={id} checked={conRep} onChange={() => cambiarModo(true)} /> Extracto bancario y REP
        </label>
      </fieldset>}
      <Label htmlFor={id}>{tipo.archivo}</Label>
      <div className="relative flex min-h-11 w-full min-w-0 items-center gap-3 rounded-md border border-input bg-background px-3 py-2 focus-within:ring-2 focus-within:ring-ring">
        <span className="shrink-0 font-medium text-primary">{pdf ? "Cambiar PDF" : "Elegir PDF"}</span>
        <span id={id + "-archivo"} className="min-w-0 truncate text-muted-foreground" aria-live="polite">{pdf?.name || "Sin archivo seleccionado"}</span>
        <Input key={tipo.archivo} id={id} type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" accept="application/pdf"
          aria-describedby={id + "-archivo"} disabled={guardar.isPending} aria-invalid={!!invalido}
          onChange={e => { seleccionar(e.target.files?.[0]); confirmar(null); guardar.reset(); }} />
      </div>
      {invalido && <p role="alert">Selecciona un PDF válido de hasta 4 MB.</p>}
      <Label htmlFor={id + "-nota"}>{tipo.nota}</Label>
      <Textarea id={id + "-nota"} value={motivo} maxLength={tipo.limite} rows={2} disabled={guardar.isPending}
        onChange={e => { confirmar(null); anotar(e.target.value); }} />
      {!notaValida && <p role="status">Completa la justificación con 8 a {tipo.limite} caracteres.</p>}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 size-4" disabled={guardar.isPending} checked={cotejado === motivo}
          onChange={e => confirmar(e.target.checked ? motivo : null)} />
        {tipo.cotejo}
      </label>
      <p className="text-muted-foreground">Guardar el expediente no aplica cobros.</p>
      <Button type="button" size="sm" variant="outline" loading={guardar.isPending} disabled={!valido || guardar.isPending} onClick={guardarPdf}>
        Guardar expediente
      </Button>
      {guardar.isError && <p role="alert">No se guardó el expediente. Revisa el PDF, el periodo y los movimientos elegidos.</p>}
    </div>
  );
}

export function ExpedienteCobro({ panel, linea, partidas, motivo = "", anotar, extracto = "", soloExtracto = false }: Props) {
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
        {q.isSuccess && partidas && anotar && <Captura key={JSON.stringify([linea.id, partidas.map(p => [p.movimiento, p.importe]), linea.versionLinea, q.data.version, extracto, soloExtracto])}
          linea={linea} panel={panel} partidas={partidas} motivo={motivo} anotar={anotar} extracto={extracto} soloExtracto={soloExtracto} />}
      </div>
    </div>
  );
}
