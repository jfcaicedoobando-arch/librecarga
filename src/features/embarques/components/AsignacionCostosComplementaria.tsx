import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import type { VistaComplementaria } from "../services/consolidacion";
import { COSTO_ADICIONAL } from "./_sections/asignacionCostosFusion";

interface Props {
  vista: VistaComplementaria;
  seleccion: Record<string, string>;
  pendiente: boolean;
  lista: boolean;
  onSeleccion: (origen: string, destino: string) => void;
  onRevisar: () => void;
}

export function AsignacionCostosComplementaria({
  vista, seleccion, pendiente, lista, onSeleccion, onRevisar,
}: Props) {
  const prefijo = useId();
  if (vista.costosOrigen.length === 0) return null;
  const asignados = new Set(Object.values(seleccion));

  return (
    <fieldset className="min-w-0 space-y-3" disabled={pendiente}>
      <legend className="font-medium">Compras y costos que se atribuyen al expediente conservado</legend>
      <p className="text-body-sm text-muted-foreground">
        Selecciona el presupuesto que sustituye cada costo o clasifícalo como adicional. Para los ajustes
        de factura, confirma su conservación. Las compras y los pagos mantienen su historial.
      </p>
      <ul className="space-y-3">
        {vista.costosOrigen.map((costo, indice) => {
          const id = prefijo + "-costo-" + indice;
          const seleccionado = seleccion[costo.id] ?? "";
          return (
            <li key={costo.id} className="space-y-1 rounded-md border p-3">
              <Label htmlFor={id}>Asignación de {costo.concepto}</Label>
              <p className="break-words text-body-sm text-muted-foreground">
                {costo.factura && <>Factura {costo.factura} · </>}
                {costo.proveedor && <>{costo.proveedor} · </>}
                {formatCurrency(costo.monto, costo.moneda)}
              </p>
              <select id={id} className="w-full rounded-md border border-input bg-background px-3 py-2"
                disabled={!costo.facturaId || costo.asignaciones !== 1}
                value={seleccionado}
                onChange={event => onSeleccion(costo.id, event.target.value)}>
                <option value="">Selecciona una asignación</option>
                {!costo.ajuste && vista.costosDestino.map(destino => (
                  <option key={destino.id} value={destino.id}
                    disabled={(asignados.has(destino.id) && seleccionado !== destino.id) || destino.moneda !== costo.moneda}>
                    {destino.concepto} · {destino.proveedor ? `${destino.proveedor} · ` : ""}
                    {formatCurrency(destino.monto, destino.moneda)}
                  </option>
                ))}
                <option value={COSTO_ADICIONAL}>
                  {costo.ajuste ? "Conservar como ajuste de factura" : "Costo adicional del expediente conservado"}
                </option>
              </select>
            </li>
          );
        })}
      </ul>
      <Button type="button" variant="outline" disabled={!lista} onClick={onRevisar}>
        Revisar asignación de compras
      </Button>
      {vista.apto && <p role="status">La asignación revisada está lista para confirmar.</p>}
    </fieldset>
  );
}
