import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { diferente, sinReferencia, tieneRelaciones } from "../domain/identificarApunte";
import { abonoProtegido, estadoAuxiliar } from "../domain/conciliacionPago";
import { libre, resto, type Apunte, type Linea } from "../domain/evidencia";
import { formatoImporteRevision as importe } from "../domain/import/importesRevision";

export type AbrirRevision = (apunte?: Apunte) => void;
type Props = { linea: Linea; moneda: string; abrir?: AbrirRevision };

function Motivo({ apunte: m, linea: l, moneda, abrir }: Props & { apunte: Apunte }) {
  const [ver, mostrar] = useState(false);
  const id = useId();
  const coincide = libre(m) === resto(l);
  const ignorado = m.estadoConciliacion === "Ignorado";
  const protegido = tieneRelaciones(m);
  return (
    <div className="space-y-1 [overflow-wrap:anywhere]">
      {ignorado ? (
        <Button type="button" variant="link" className="h-auto min-h-11 p-0" aria-expanded={ver}
          aria-controls={id} onClick={() => mostrar(!ver)}>Ignorado · Revisar motivo</Button>
      ) : <strong>Fuera de la selección</strong>}
      {abonoProtegido(m) && <p>{estadoAuxiliar(m)}</p>}
      <p>
        {m.concepto} · {importe(m.importe, moneda)}
        {m.motivoIgnorar && " · " + m.motivoIgnorar}
        {coincide && !m.referencia.trim() && " · " + sinReferencia(m)}
        {coincide && diferente(m, l.fecha, l.referencia) &&
          (m.importe > 0 ? " · Referencia distinta. Comprueba el ordenante." : " · Referencia distinta. Comprueba el beneficiario.")}
      </p>
      {ignorado && <div id={id} hidden={!ver} className="space-y-1 rounded-md bg-muted p-3">
        <p className="font-medium">Ya incluido en el saldo del auxiliar</p>
        <p>Referencia del banco · {l.referencia || "Sin referencia"}</p>
        <p>Referencia del auxiliar · {m.referencia || "Sin referencia"}</p>
        {protegido ? <p>Revisa las relaciones existentes antes de reactivar este apunte.</p> :
          <p>Comprueba el motivo y la identidad de la contraparte antes de vincular. Evita crear otro movimiento.</p>}
        {abrir && coincide && !protegido && <Button type="button" variant="outline" onClick={() => abrir(m)}>
          Revisar reactivación y vínculo
        </Button>}
      </div>}
    </div>
  );
}

export function ApuntesExcluidos({ apuntes, ...props }: Props & { apuntes: Apunte[] }) {
  if (!apuntes.length) return null;
  return <aside aria-label="Apuntes excluidos del reparto" className="space-y-2">
    {apuntes.map(m => <Motivo key={m.id} apunte={m} {...props} />)}
  </aside>;
}
