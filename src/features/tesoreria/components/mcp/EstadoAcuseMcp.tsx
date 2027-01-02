import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { label, polizaDelAcuse } from "@/features/contabilidad";
import { formatFechaHora } from "@/lib/formatters";
import { numeroVinculos } from "../../domain/acuseMcp";
import { formatoImporteRevision } from "../../domain/import/importesRevision";
import type { useDetalleMcp } from "../../hooks/useSolicitudesMcp";
import type { DetalleMcp } from "../../services/mcp";
import { AcuseConsolidacion } from "./CompararEmbarques";
import { Documentos } from "./CompararVinculos";

function EstadoPuente({ puente }: Pick<DetalleMcp, "puente">) {
  return <p>LibrePaq · {puente.pausa ? "Envíos en pausa" : "Vinculación " + label(puente.estado)} ·
    {" "}{puente.entrega ? label(puente.entrega) : "Sin acuse de entrega"} · {puente.poliza ? polizaDelAcuse(puente.poliza) : "Contabilización sin confirmar"}</p>;
}

function VinculosDelAcuse({ resumen: r, acuse }: DetalleMcp) {
  if (!acuse?.vinculos) return null;
  return (
    <ul className="divide-y">
      {acuse.vinculos.map((v, i) => {
        const original = (r.accion === "vinculos" || r.accion === "vinculos_individuales") && r.partidas?.find(p =>
          p.linea === v.linea && p.movimiento === v.movimiento && p.importe === v.importe);
        return <li className="py-2" key={v.id}>
          <p>Vínculo {i + 1} · {formatoImporteRevision(v.importe, r.moneda)}</p>
          <Documentos partida={v.documentos ? v : original || v} moneda={r.moneda} />
        </li>;
      })}
    </ul>
  );
}

function Acuse({ propuesta }: { propuesta: DetalleMcp }) {
  const { acuse: a, puente, resumen } = propuesta;
  if (!a) return null;
  if (resumen.accion === "consolidacion_embarques")
    return <AcuseConsolidacion resumen={resumen} acuse={a} />;
  const total = resumen.accion === "apuntes_extracto" ? a.vinculos?.length ?? 0 : numeroVinculos({ resumen, acuse: a });
  return (
    <div role="status" className="space-y-1 break-words rounded-md bg-muted p-3">
      <SectionHeading as="h3" variant="subsection">Propuesta {a.estado} en LibreCarga</SectionHeading>
      {total > 0 && <p className="font-medium">{total === 1 ? "1 vínculo registrado" : total + " vínculos registrados"}</p>}
      <p>{formatFechaHora(a.fecha)} · {a.motivo}</p>
      <details>
        <summary className="cursor-pointer">Datos del acuse</summary>
        <p>Acuse {a.solicitud} · Responsable {a.responsable}</p>
        {a.vinculos?.map((v, i) => <p key={v.id}>Vínculo {i + 1} · {v.id} · Movimiento {v.movimiento} · Línea {v.linea}</p>)}
      </details>
      {a.pago && <p>Registro {a.pago}</p>}
      {a.actual != null && <p>Auxiliar corregido · {formatoImporteRevision(a.actual, resumen.moneda)}</p>}
      {a.movimiento && <p>Movimiento {a.movimiento}{a.vinculo && <> · Vínculo {a.vinculo}</>}</p>}
      {a.revision && <p>Revisión {a.revision}</p>}
      <VinculosDelAcuse {...propuesta} />
      {a.pago && <EstadoPuente puente={puente} />}
    </div>
  );
}

type EstadoAcuseProps = Pick<ReturnType<typeof useDetalleMcp>, "consulta" | "lecturas" | "actualizar">;

export function EstadoAcuseMcp({ consulta, lecturas, actualizar }: EstadoAcuseProps) {
  return <>
    {consulta.data?.acuse && <Acuse propuesta={consulta.data} />}
    {consulta.isError && <p role="alert">No se pudo actualizar el detalle. Se conserva el último acuse confirmado.</p>}
    {lecturas === "actualizando" && <p role="status">Actualizando conciliación…</p>}
    {lecturas === "incompletas" && <div role="alert">
      <p>Acuse comprobado. Falta actualizar la conciliación. Se volverán a consultar únicamente las lecturas.</p>
      <Button type="button" variant="outline" onClick={actualizar}>Actualizar conciliación</Button>
    </div>}
  </>;
}
