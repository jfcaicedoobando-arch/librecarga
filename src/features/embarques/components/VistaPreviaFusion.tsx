import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AsignacionCostosComplementaria } from "./AsignacionCostosComplementaria";
import type { VistaComplementaria, VistaDocumental } from "../services/consolidacion";

interface Props {
  vista: VistaDocumental | VistaComplementaria;
  motivo: string;
  pendiente: boolean;
  seleccion: Record<string, string>;
  lista: boolean;
  onMotivo: (motivo: string) => void;
  onSeleccion: (origen: string, destino: string) => void;
  onRevisar: () => void;
}

export function VistaPreviaFusion({ vista, motivo, pendiente, seleccion, lista, onMotivo, onSeleccion, onRevisar }: Props) {
  return (
    <div aria-live="polite" className="space-y-3 text-body">
      <dl className="grid grid-cols-2 gap-2">
        <dt>Duplicado</dt><dd>{vista.origen.folio} · {vista.origen.master}</dd>
        <dt>Se conserva</dt><dd>{vista.destino.folio} · {vista.destino.master}</dd>
        <dt>House y contenedor</dt><dd>{vista.house} · {vista.contenedor}</dd>
        <dt>Factura conservada</dt><dd>{vista.factura ?? "Sin factura"}{vista.importe === null ? "" : ` · ${vista.moneda} ${vista.importe}`}</dd>
      </dl>
      {vista.bloqueos.length > 0 && (
        <ul className="list-disc space-y-1 pl-5" role="alert">{vista.bloqueos.map((bloqueo) => <li key={bloqueo}>{bloqueo}</li>)}</ul>
      )}
      {vista.consolidado && <p>La fusión de estos expedientes ya está registrada.</p>}
      {vista.modalidad === "complementaria" && !vista.consolidado && (
        <AsignacionCostosComplementaria
          vista={vista} seleccion={seleccion} lista={lista} pendiente={pendiente}
          onSeleccion={onSeleccion} onRevisar={onRevisar}
        />
      )}
      {vista.apto && !vista.consolidado && (
        <div className="space-y-2">
          {vista.modalidad !== "complementaria" && vista.costosOrigen.length > 0 && (
            <>
              <p>Costos del duplicado que quedarán como antecedente</p>
              <ul className="list-disc pl-5">
                {vista.costosOrigen.map(({ concepto, proveedor, moneda, monto }, index) => (
                  <li key={index}>{concepto} · {proveedor} · {moneda} {monto}</li>
                ))}
              </ul>
            </>
          )}
          <Label htmlFor="fusion-motivo">Motivo y evidencia de la duplicidad</Label>
          <p id="fusion-motivo-ayuda" className="text-body-sm text-muted-foreground">
            Incluye los dos números de Master si difieren. Usa entre 25 y 400 caracteres.
          </p>
          <Textarea id="fusion-motivo" aria-describedby="fusion-motivo-ayuda" rows={3} maxLength={400}
            disabled={pendiente} value={motivo} onChange={event => onMotivo(event.target.value)} />
        </div>
      )}
    </div>
  );
}
