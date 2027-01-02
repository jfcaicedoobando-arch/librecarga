import { avisoIncompleto, faltaExpediente } from "../../domain/acuseMcp";
import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Link } from "react-router";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { formatoImporteRevision } from "../../domain/import/importesRevision";
import type { DetalleMcp, PartidaMcp } from "../../services/mcp";

type Resumen = Exclude<DetalleMcp["resumen"], { accion: "corregir_lote" | "consolidacion_embarques" | "apuntes_extracto" }>;

export function Documentos({ partida: p, moneda }: { partida: Partial<PartidaMcp>; moneda: string }) {
  const { role } = usePermissions();
  return <>
    {p.documentos?.map(d => {
      const compra = d.tipo === "pago";
      const url = (compra ? "/compras/facturas/" : "/facturacion/") + d.factura;
      const rep = typeof d.folioRep === "number" ? "P" + d.folioRep : d.folioRep;
      const etiqueta = compra
        ? [d.nombreProveedor, d.interno, d.folio, d.expediente].filter(Boolean).join(" · ") || "Factura de proveedor"
        : (d.folio || "Factura") + " · REP " + (rep || d.estadoRep || "por verificar");
      return (
        <p key={d.pago} className="flex flex-wrap justify-between gap-x-3">
          {hasRouteAccess(role, url)
            ? <Link className="text-primary underline" to={compra ? url : url + "?tab=cobros#cobro-" + d.pago}>{etiqueta}</Link>
            : etiqueta}
          <span className="tabular-nums">{formatoImporteRevision(d.monto, moneda)}</span>
        </p>
      );
    })}
    {p.documentosTruncados && <p>Desglose parcial. Consulta el lote antes de decidir.</p>}
    {!p.estadoReferencia && p.referenciaCoincide === false && <p>{p.documentos?.some(d => d.tipo === "pago") ? "Coteja el folio y el beneficiario con la orden de pago." : "Referencia no comprobada. Verifica el ordenante con el aviso."}</p>}
    {p.elegible === false && <p>{p.estadoConciliacion === "Ignorado" ? "Ignorado · Revisar motivo" : "Apunte no disponible"}</p>}
  </>;
}

function SoporteVinculos({ resumen: r, cerrado }: { resumen: Resumen; cerrado: boolean }) {
  const lineas = r.partidas ?? [];
  const pendiente = avisoIncompleto(lineas) ?? r;
  const parametros = new URLSearchParams({ cuenta: r.cuenta, mes: pendiente.fecha.slice(0, 7), linea: pendiente.linea });
  return <>
    {!lineas.some(p => p.requiereAviso) && r.estadoAviso === "vigente" && r.versionAviso && <p>Aviso vigente · versión {r.versionAviso}</p>}
    {!cerrado && faltaExpediente(r) && <p role="status">
      {r.requiereAviso === undefined ? "Actualización pendiente. " : "Revisa las partidas y el aviso. "}
      <Link className="font-medium text-primary underline" to={"/tesoreria/conciliacion?" + parametros}>Completar expediente</Link>
      {" "}y preparar una nueva propuesta.
    </p>}
  </>;
}

function EstadoAviso({ partida: p }: { partida: PartidaMcp }) {
  return p.estadoAviso === "vigente" && p.avisoId && p.versionAviso
    ? <p>Aviso vigente · versión {p.versionAviso}</p>
    : <p>Aviso {p.estadoAviso === "desactualizado" ? "desactualizado" : "por comprobar"}</p>;
}

export type RevisionPares = {
  seleccionados: string[];
  marcar: (clave: string, marcado: boolean) => void;
  bloqueada: boolean;
};

function ParIndividual({ partida: p, numero, moneda, revision }: {
  partida: PartidaMcp; numero: number; moneda: string; revision?: RevisionPares;
}) {
  const id = useId();
  const clave = p.linea + p.movimiento;
  return <div className="space-y-1 break-words">
    <p>Banco · {formatoImporteRevision(p.importeBanco, moneda)} · {p.referenciaBanco || "Sin referencia"} · Línea {p.linea}</p>
    <p>Auxiliar · {p.conceptoMovimiento || "Sin concepto"} · {p.referenciaMovimiento || "Sin referencia"} · Movimiento {p.movimiento}</p>
    {p.estadoReferencia === "incompleta" && <p className="font-medium">Referencia no comprobada. Confirma el par con otra evidencia o devuélvelo.</p>}
    {revision && <div className="flex items-center gap-2">
      <Checkbox id={id} disabled={revision.bloqueada} checked={revision.seleccionados.includes(clave)}
        onCheckedChange={estado => revision.marcar(clave, estado === true)} />
      <Label htmlFor={id} className="font-normal">Confirmo que la línea y el movimiento del par {numero} corresponden a la misma operación.</Label>
    </div>}
  </div>;
}

export function CompararVinculos({ resumen: r, cerrado, revision }: {
  resumen: Resumen; cerrado: boolean; revision?: RevisionPares;
}) {
  const importe = (n: number) => formatoImporteRevision(n, r.moneda);
  return <>
    {r.modo === "remesa" && r.remanenteRemesa != null && <p>Importe pendiente de la remesa · {importe(r.remanenteRemesa)}</p>}
    <SoporteVinculos resumen={r} cerrado={cerrado} />
    <ol className="divide-y">
      {r.partidas?.map((p, i) => (
        <li key={p.linea + p.movimiento} className="space-y-1 py-3">
          <p>{i + 1} · {p.fecha} · Aplicar <strong>{importe(p.importe)}</strong> del renglón bancario al movimiento del {p.fechaMovimiento}.</p>
          {p.requiereAviso && r.partidas?.findIndex(otra => otra.linea === p.linea) === i && <EstadoAviso partida={p} />}
          {p.disponible != null && <p>Disponible en el auxiliar · {importe(p.disponible)}</p>}
          {!cerrado && <Documentos partida={p} moneda={r.moneda} />}
          <p>Pendiente del movimiento · {importe(p.remanenteAuxiliar)}</p>
          {r.accion === "vinculos_individuales" && <ParIndividual partida={p} numero={i + 1} moneda={r.moneda} revision={revision} />}
          {(r.modo === "exactos" || r.modo === "individuales") && <p>Pendiente del banco · {importe(p.remanenteBanco)}</p>}
          <details className="text-body-sm text-muted-foreground">
            <summary className="cursor-pointer">Identificadores de la partida {i + 1}</summary>
            <p>Línea {p.linea} · Movimiento {p.movimiento}{p.cliente && " · Cliente " + p.cliente}</p>
            {p.avisoId && <p>Aviso {p.avisoId}</p>}
          </details>
        </li>
      ))}
    </ol>
  </>;
}

export function Clasificacion({ resumen: r }: { resumen: Resumen }) {
  if (r.accion === "vinculos_individuales") return null;
  return <>
    <p>Clasificación actual · {r.naturaleza} · {r.soporte}</p>
    {r.accion === "clasificar" && <>
      <p>Clasificación propuesta · <strong>{r.naturalezaPropuesta} · {r.soportePropuesto}</strong></p>
      <p>Verifica que cuentas con ese soporte. Sólo cambia la clasificación de la línea. Los vínculos y saldos se conservan.</p>
      {r.remanenteBanco != null && <p>Pendiente del banco · {formatoImporteRevision(r.remanenteBanco, r.moneda)}</p>}
    </>}
  </>;
}
