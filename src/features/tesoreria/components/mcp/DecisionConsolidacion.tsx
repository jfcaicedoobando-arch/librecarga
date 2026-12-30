import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { formatFechaHora } from "@/lib/formatters";
import { bloqueosConsolidacion, confirmarConsolidacion, type ConsolidacionMcp } from "../../domain/consolidacionMcp";
import { formatoImporteRevision } from "../../domain/import/importesRevision";
import type { useDetalleMcp } from "../../hooks/useSolicitudesMcp";
import type { DetalleMcp } from "../../services/mcp";

function useVencida(vence: string) {
  const [vencida, marcar] = useState(() => !(Date.parse(vence) > Date.now()));
  useEffect(() => {
    if (vencida) return;
    const reloj = window.setTimeout(() => marcar(true), Math.max(0, Date.parse(vence) - Date.now()));
    return () => window.clearTimeout(reloj);
  }, [vence, vencida]);
  return vencida;
}

function faltaRevision(motivo: string, coincide: boolean, pagos: boolean, revisada: boolean) {
  return !coincide || !pagos || !revisada || motivo.length < 20;
}

export function DecisionConsolidacion({ resumen: r, propuesta, detalle }: {
  resumen: ConsolidacionMcp; propuesta: DetalleMcp; detalle: ReturnType<typeof useDetalleMcp>;
}) {
  const { role } = usePermissions();
  const { decidir, consulta, decidirUnaVez } = detalle;
  const [motivo, escribir] = useState("");
  const [destino, confirmar] = useState("");
  const [pagos, cotejar] = useState(false);
  const [revisada, revisar] = useState(false);
  const prefijo = useId();
  const vencida = useVencida(propuesta.vence);
  if (role !== "admin" && role !== "admin_org")
    return <p role="status">Solo un administrador de la empresa puede decidir esta consolidación.</p>;
  if (vencida) return <p role="alert">La propuesta venció. Prepara otra y revisa de nuevo ambos expedientes.</p>;
  const ocupado = decidir.isPending || consulta.isFetching;
  const base = { id: propuesta.id, version: propuesta.version, motivo: motivo.trim() };
  const bloqueos = bloqueosConsolidacion(r, propuesta.puente.pausa);
  const coincide = destino.trim() === r.expedienteDestino;
  const pendiente = ocupado || !!bloqueos.length || faltaRevision(base.motivo, coincide, pagos, revisada);
  const importe = formatoImporteRevision(r.importe, r.moneda);
  return (
    <div className="lc-editor space-y-3">
      <p>La propuesta vence el {formatFechaHora(propuesta.vence)}.</p>
      {bloqueos.length > 0 && <div role="alert" className="text-destructive">
        <p>No se puede aprobar esta propuesta.</p>
        <ul>{bloqueos.map(b => <li key={b}>{b}</li>)}</ul>
      </div>}
      <div className="space-y-1">
        <Label htmlFor={prefijo + "-motivo"}>Motivo de tu decisión</Label>
        <Textarea id={prefijo + "-motivo"} aria-describedby={prefijo + "-longitud"} maxLength={400}
          disabled={ocupado} value={motivo} onChange={e => escribir(e.target.value)} />
        <p className="text-muted-foreground" id={prefijo + "-longitud"}>
          {base.motivo.length} de 400 caracteres. Para aprobar escribe al menos 20.</p>
      </div>
      <fieldset className="min-w-0 space-y-3 rounded-md border p-3" disabled={ocupado || !!bloqueos.length}>
        <legend className="px-1 font-medium">Revisión personal para aprobar</legend>
        <div className="flex items-start gap-2">
          <Checkbox id={prefijo + "-pagos"} checked={pagos} onCheckedChange={v => cotejar(v === true)} />
          <Label htmlFor={prefijo + "-pagos"} className="font-normal leading-normal">
            Confirmo el pago original de {importe} de {r.folioOrigen} y el registro duplicado de {importe} de {r.folioDestino}.
          </Label>
        </div>
        <div className="flex items-start gap-2">
          <Checkbox id={prefijo + "-revision"} checked={revisada} onCheckedChange={v => revisar(v === true)} />
          <Label htmlFor={prefijo + "-revision"} className="font-normal leading-normal">
            Revisé personalmente los comprobantes, los BL, el contenedor, el flete, los costos restantes y las ventas.
            Confirmo que es la misma operación y comprendo el efecto de cancelar {r.expedienteOrigen} por duplicidad.
          </Label>
        </div>
        <div className="space-y-1">
          <Label htmlFor={prefijo + "-destino"}>Escribe {r.expedienteDestino} para confirmar el destino</Label>
          <Input id={prefijo + "-destino"} value={destino} autoComplete="off" spellCheck={false}
            aria-invalid={!!destino && !coincide} aria-describedby={prefijo + "-estado"} onChange={e => confirmar(e.target.value)} />
          <p id={prefijo + "-estado"} role="status">{destino && !coincide ? "El expediente de destino no coincide." : ""}</p>
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pendiente} onClick={() => {
          if (!pendiente && Date.parse(propuesta.vence) > Date.now()) decidirUnaVez({
            ...base, accion: "aprobar", revisionConfirmada: true, consolidacionConfirmada: confirmarConsolidacion(r),
          });
        }}>Aprobar consolidación</Button>
        <Button type="button" variant="outline" disabled={ocupado || !base.motivo}
          onClick={() => decidirUnaVez({ ...base, accion: "rechazar" })}>Rechazar</Button>
        <Button type="button" variant="outline" disabled={ocupado || !base.motivo}
          onClick={() => decidirUnaVez({ ...base, accion: "devolver" })}>Devolver</Button>
      </div>
      {decidir.isPending && <p role="status">Enviando decisión…</p>}
    </div>
  );
}
