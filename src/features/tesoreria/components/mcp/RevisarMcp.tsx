import { ResumenLote } from "../ResumenLote";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatFechaHora } from "@/lib/formatters";
import { formatoImporteRevision } from "../../domain/import/importesRevision";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDetalleMcp } from "../../hooks/useSolicitudesMcp";
import { ErrorMcp, type DetalleMcp, type SesionMcp } from "../../services/mcp";
import { Clasificacion, CompararVinculos, type RevisionPares } from "./CompararVinculos";
import { faltaExpediente } from "../../domain/acuseMcp";
import { CompararEmbarques } from "./CompararEmbarques";
import { DecisionConsolidacion } from "./DecisionConsolidacion";
import { ResumenApuntesExtracto } from "../ResumenApuntesExtracto";
import { EstadoAcuseMcp } from "./EstadoAcuseMcp";

const acciones = {
  corregir_lote: "Corregir importe del lote",
  cobro: "Registrar cobro y vincular",
  pago: "Registrar pago y vincular",
  vincular: "Vincular movimiento existente",
  vinculos: "Confirmar vínculos",
  aclarar: "Guardar aclaración",
  clasificar: "Guardar clasificación",
  vinculos_individuales: "Confirmar vínculos individuales",
  apuntes_extracto: "Confirmar apuntes y vínculos",
};

const etiquetaDestino = (accion: string) => accion === "vincular" ? "Movimiento" : "Factura";

function SaldoFactura({ previo, final, moneda }: { previo: number | null; final: number | null; moneda: string }) {
  if (previo == null || final == null) return null;
  return <p>Saldo de factura · {formatoImporteRevision(previo, moneda)} → {formatoImporteRevision(final, moneda)}</p>;
}

function Resumen({ propuesta, revision }: { propuesta: DetalleMcp; revision?: RevisionPares }) {
  const { resumen: r } = propuesta;
  if (r.accion === "consolidacion_embarques") return <CompararEmbarques resumen={r} pausada={propuesta.puente.pausa} />;
  if (r.accion === "apuntes_extracto") return (
    <div className="space-y-2">
      <SectionHeading as="h3" variant="subsection">Conciliación desde el extracto</SectionHeading>
      <ResumenApuntesExtracto vista={r} />
      <p>Motivo propuesto · {r.motivo}</p>
    </div>
  );
  if (r.accion === "corregir_lote") return (
    <div className="space-y-2">
      <ResumenLote vista={r} />
      <p className="break-words">Motivo propuesto · {r.motivo}</p>
    </div>
  );
  const importe = (v: number) => formatoImporteRevision(v, r.moneda);
  return (
    <div className="lc-comparison space-y-2 break-words">
      <SectionHeading as="h3" variant="subsection" description={r.empresa}>{acciones[r.accion]}</SectionHeading>
      <p>{r.banco} · {r.ultimos ? "•••• " + r.ultimos : "Terminación pendiente"} · {r.fecha} · <strong>{importe(r.importe)}</strong></p>
      {!["vinculos", "vinculos_individuales"].includes(r.accion) && <p>Referencia bancaria · {r.referencia || "Sin referencia"} · Evidencia {r.linea}</p>}
      {r.partidas && <CompararVinculos resumen={r} revision={revision} cerrado={!!propuesta.acuse?.vinculos?.length} />}
      <Clasificacion resumen={r} />
      {r.destino && <p>{etiquetaDestino(r.accion)} · {r.documento} {r.tercero} · {r.destino}</p>}
      {r.forma && <p>Forma de pago · {r.forma} {r.forma === "03" && "Transferencia"} · Tipo de cambio {r.tipoCambio}</p>}
      <p>Saldo del auxiliar · {importe(r.saldo)} → {importe(r.saldoFinal)}</p>
      <SaldoFactura previo={r.cartera} final={r.carteraFinal} moneda={r.moneda} />
      <p>Motivo propuesto · {r.motivo}</p>
      <details className="text-muted-foreground">
        <summary className="cursor-pointer">Identificadores de la propuesta</summary>
        Propuesta {propuesta.id} · Autor {propuesta.autor} · Versión {propuesta.version.slice(0, 12)}
        {r.statementId && <p>Estado bancario {r.statementId} · versión {r.versionDocumento}</p>}
      </details>
      {r.accion === "cobro" && <p>El registro no emite REP. Revisa el complemento en Cobranza.</p>}
    </div>
  );
}

function decisionBloqueada({ consulta, decidir }: ReturnType<typeof useDetalleMcp>, motivo: string) {
  return decidir.isPending || decidir.isError || consulta.isFetching || !motivo.trim();
}

const requiereConfirmacion = new Set<string | undefined>(["clasificar", "vinculos_individuales", "apuntes_extracto"]);

function useRevisionPares({ consulta, decidir }: ReturnType<typeof useDetalleMcp>) {
  const [seleccionados, seleccionar] = useState<string[]>([]);
  const r = consulta.data?.resumen;
  const individuales = r?.accion === "vinculos_individuales";
  const pares = individuales ? r.partidas?.map(({ linea, movimiento }) => ({ linea, movimiento })) : undefined;
  const pendientes = pares?.some(p => !seleccionados.includes(p.linea + p.movimiento));
  const revision: RevisionPares | undefined = individuales && !consulta.data?.acuse ? {
    seleccionados, bloqueada: decidir.isPending || decidir.isError || consulta.isFetching,
    marcar: (clave, valor) => seleccionar(prev => valor ? [...prev, clave] : prev.filter(k => k !== clave)),
  } : undefined;
  const confirmacion = {
    ...(requiereConfirmacion.has(r?.accion) ? { revisionConfirmada: true as const } : {}),
    ...(pares ? { paresConfirmados: pares } : {}),
  };
  return { revision, pendientes, confirmacion, reiniciar: () => seleccionar([]) };
}

export function RevisarMcp({ sesion, id }: { sesion: SesionMcp; id: string }) {
  const motivoId = useId();
  const checkId = useId();
  const detalle = useDetalleMcp(sesion, id);
  const { consulta, decidir, decidirUnaVez, comprobar } = detalle;
  const [motivo, escribir] = useState("");
  const [revisada, revisar] = useState(false);
  const [intento, reiniciarConsolidacion] = useState(0);
  const { revision, pendientes, confirmacion, reiniciar } = useRevisionPares(detalle);
  const actualizar = () => { revisar(false); reiniciar(); reiniciarConsolidacion(n => n + 1); escribir(""); void comprobar(); };
  if (consulta.isError && !consulta.data?.acuse) return <>
    <p role="alert" className="text-body-sm text-destructive">No se puede consultar la propuesta. Verifica empresa, cuenta, permisos y vigencia del enlace.</p>
    <Button type="button" variant="outline" disabled={consulta.isFetching} onClick={actualizar}>Actualizar y comprobar acuse</Button>
  </>;
  const propuesta = consulta.data;
  if (!propuesta) return <p role="status">Consultando propuesta…</p>;
  const r = propuesta.resumen;
  const bloqueada = decisionBloqueada(detalle, motivo);
  return (
    <>
      <EstadoAcuseMcp consulta={consulta} lecturas={detalle.lecturas} actualizar={detalle.actualizar} />
      <Resumen propuesta={propuesta} revision={revision} />
      {!propuesta.acuse && (decidir.isError ? (
        <div role="alert">
          <p>{decidir.error instanceof ErrorMcp ? decidir.error.message : "Actualiza para recuperar el acuse."}</p>
          <p>Decisión suspendida. Consulta el resultado antes de iniciar otra revisión.</p>
        </div>
      ) : r.accion === "consolidacion_embarques" ? (
        <DecisionConsolidacion key={r.revision + intento} resumen={r} propuesta={propuesta} detalle={detalle} />
      ) : (
        <div className="lc-editor space-y-3">
          <p>Vence {formatFechaHora(propuesta.vence)}. Esta acción sólo registra una operación ya realizada. No ordena transferencias.</p>
          <div className="space-y-1">
            <Label htmlFor={motivoId}>Motivo de tu decisión</Label>
            <Textarea id={motivoId} value={motivo} maxLength={400} disabled={decidir.isPending} onChange={e => escribir(e.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id={checkId} checked={revisada} disabled={decidir.isPending} onCheckedChange={v => revisar(v === true)} />
            <Label htmlFor={checkId} className="font-normal">Revisé la evidencia, la cuenta y el efecto en los saldos.</Label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={bloqueada || !revisada || pendientes || (r.accion !== "apuntes_extracto" && faltaExpediente(r))} onClick={() =>
              decidirUnaVez({ accion: "aprobar", id, version: propuesta.version, motivo, ...confirmacion })}>
              {acciones[r.accion]}
            </Button>
            <Button type="button" variant="outline" disabled={bloqueada} onClick={() =>
              decidirUnaVez({ accion: "rechazar", id, version: propuesta.version, motivo })}>Rechazar</Button>
            <Button type="button" variant="outline" disabled={bloqueada} onClick={() =>
              decidirUnaVez({ accion: "devolver", id, version: propuesta.version, motivo })}>Devolver</Button>
          </div>
          {decidir.isPending && <p role="status">Enviando decisión…</p>}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" disabled={consulta.isFetching || decidir.isPending}
        onClick={actualizar}>Actualizar y comprobar acuse</Button>
    </>
  );
}
