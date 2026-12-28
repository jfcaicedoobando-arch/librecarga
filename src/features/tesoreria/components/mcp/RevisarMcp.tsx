import { ResumenLote } from "../ResumenLote";
import { label, polizaDelAcuse } from "@/features/contabilidad";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatFechaHora } from "@/lib/formatters";
import { formatoImporteRevision } from "../../domain/import/importesRevision";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDetalleMcp } from "../../hooks/useSolicitudesMcp";
import type { DetalleMcp, SesionMcp } from "../../services/mcp";

const acciones = {
  corregir_lote: "Corregir importe del lote",
  cobro: "Registrar cobro y vincular",
  pago: "Registrar pago y vincular",
  vincular: "Vincular movimiento existente",
  vinculos: "Confirmar vínculos",
  aclarar: "Guardar aclaración",
};

function Resumen({ propuesta }: { propuesta: DetalleMcp }) {
  const { resumen: r } = propuesta;
  if (r.accion === "corregir_lote") return (
    <div className="space-y-2">
      <ResumenLote vista={r} />
      <p className="break-words">Motivo propuesto · {r.motivo}</p>
    </div>
  );
  const importe = (v: number) => formatoImporteRevision(v, r.moneda);
  return (
    <div className="space-y-2 break-words">
      <SectionHeading as="h3" variant="subsection">{acciones[r.accion]} · {r.empresa}</SectionHeading>
      <p>{r.banco} · {r.ultimos ? "•••• " + r.ultimos : "Terminación pendiente"} · {r.fecha} · <strong>{importe(r.importe)}</strong></p>
      {r.accion !== "vinculos" && <p>Referencia bancaria · {r.referencia || "Sin referencia"} · Evidencia {r.linea}</p>}
      {r.partidas && (
        <>
          <p>Estado bancario {r.statementId} · versión {r.versionDocumento}</p>
          {r.modo === "remesa" && r.remanenteRemesa != null && <p>Importe pendiente de la remesa · {importe(r.remanenteRemesa)}</p>}
          <ul className="list-disc space-y-1 pl-5">
            {r.partidas.map(p => (
              <li key={p.movimiento}>
                {p.fecha} · Aplicar <strong>{importe(p.importe)}</strong> del renglón {p.linea} al movimiento {p.movimiento} del {p.fechaMovimiento}.
                {" "}Pendiente del movimiento · {importe(p.remanenteAuxiliar)}
              </li>
            ))}
          </ul>
        </>
      )}
      <p>Clasificación actual · {r.naturaleza} · {r.soporte}</p>
      {r.destino && <p>{r.accion === "vincular" ? "Movimiento" : "Factura"} · {r.documento} {r.tercero} · {r.destino}</p>}
      {r.forma && <p>Forma de pago · {r.forma} {r.forma === "03" && "Transferencia"} · Tipo de cambio {r.tipoCambio}</p>}
      <p>Saldo del auxiliar · {importe(r.saldo)} → {importe(r.saldoFinal)}</p>
      {r.cartera !== null && r.carteraFinal !== null && <p>Saldo de factura · {importe(r.cartera)} → {importe(r.carteraFinal)}</p>}
      <p>Motivo propuesto · {r.motivo}</p>
      <p className="text-muted-foreground">Propuesta {propuesta.id} · Autor {propuesta.autor} · Versión {propuesta.version.slice(0, 12)}</p>
      {r.accion === "cobro" && <p>El registro no emite REP. Revisa el complemento en Cobranza.</p>}
    </div>
  );
}

function Acuse({ propuesta }: { propuesta: DetalleMcp }) {
  const { acuse: a, puente } = propuesta;
  if (!a) return null;
  return (
    <div role="status" className="space-y-1 break-words rounded-md bg-muted p-3">
      <SectionHeading as="h3" variant="subsection">Propuesta {a.estado} en LibreCarga</SectionHeading>
      <p>Acuse {a.solicitud} · {formatFechaHora(a.fecha)}</p>
      <p>Responsable {a.responsable} · {a.motivo}</p>
      {a.pago && <p>Registro {a.pago}</p>}
      {a.actual != null && <p>Auxiliar corregido · {formatoImporteRevision(a.actual, propuesta.resumen.moneda)}</p>}
      {a.movimiento && !a.vinculo && <p>Movimiento {a.movimiento}</p>}
      {a.movimiento && a.vinculo && <p>Movimiento {a.movimiento} · Vínculo {a.vinculo}</p>}
      {a.revision && <p>Revisión {a.revision}</p>}
      {a.vinculos && (
        <ul className="list-disc space-y-1 pl-5">
          {a.vinculos.map(v => (
            <li key={v.id}>Vínculo {v.id} · {formatoImporteRevision(v.importe, propuesta.resumen.moneda)}</li>
          ))}
        </ul>
      )}
      {a.pago && (
        <p>LibrePaq · {puente.pausa ? "Envíos en pausa" : "Vinculación " + label(puente.estado)} ·
          {" "}{puente.entrega ? label(puente.entrega) : "Sin acuse de entrega"} · {puente.poliza ? polizaDelAcuse(puente.poliza) : "Contabilización sin confirmar"}</p>
      )}
    </div>
  );
}

export function RevisarMcp({ sesion, id }: { sesion: SesionMcp; id: string }) {
  const motivoId = useId();
  const checkId = useId();
  const { consulta, decidir } = useDetalleMcp(sesion, id);
  const [motivo, escribir] = useState("");
  const [revisada, revisar] = useState(false);
  if (consulta.isError) return <p role="alert" className="text-body-sm text-destructive">No se puede consultar la propuesta. Verifica empresa, cuenta, permisos y vigencia del enlace.</p>;
  const propuesta = consulta.data;
  if (!propuesta) return <p role="status">Consultando propuesta…</p>;
  const bloqueada = decidir.isPending || consulta.isFetching || !motivo.trim();
  return (
    <>
      <Resumen propuesta={propuesta} />
      {propuesta.acuse ? <Acuse propuesta={propuesta} /> : (
        <div className="space-y-3">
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
            <Button type="button" disabled={bloqueada || !revisada} onClick={() =>
              decidir.mutate({ accion: "aprobar", id, version: propuesta.version, motivo })}>
              {acciones[propuesta.resumen.accion]}
            </Button>
            <Button type="button" variant="outline" disabled={bloqueada} onClick={() =>
              decidir.mutate({ accion: "rechazar", id, version: propuesta.version, motivo })}>Rechazar</Button>
            <Button type="button" variant="outline" disabled={bloqueada} onClick={() =>
              decidir.mutate({ accion: "devolver", id, version: propuesta.version, motivo })}>Devolver</Button>
          </div>
          {decidir.error && <p role="alert" className="text-body-sm text-destructive">{decidir.error.message}</p>}
        </div>
      )}
      <Button type="button" size="sm" variant="outline" disabled={consulta.isFetching || decidir.isPending}
        onClick={() => void consulta.refetch()}>Actualizar y comprobar acuse</Button>
    </>
  );
}
