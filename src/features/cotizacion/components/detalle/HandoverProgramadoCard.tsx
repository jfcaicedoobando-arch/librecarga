/**
 * Cotización aceptada con tarifa que aún no inicia: el comercial captura la
 * fecha estimada de operación y, desde el inicio de la tarifa, pasa a handover
 * manualmente. Todo se valida de nuevo en la base.
 */
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatFechaDia } from "@/lib/formatters/dates";
import { cn } from "@/lib/utils";
import { fechaEstimadaValida } from "../../domain/handoverProgramado";
import { useHandoverProgramado, type CotizacionProgramada } from "../../hooks/useHandoverProgramado";

interface Props {
  cotizacion: CotizacionProgramada;
  puedeEditar: boolean;
}

export function HandoverProgramadoCard({ cotizacion, puedeEditar }: Props) {
  const programacion = useHandoverProgramado(cotizacion);
  if (!programacion) return null;
  const { fecha, setFecha, fechaGuardada, inicioTarifa, color, puedePasar, guardar, pasar } = programacion;

  return (
    <Card className={cn(color === "verde" ? "border-2 border-success" : "border border-warning")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarClock className="size-5" aria-hidden />Pendiente de handover</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {inicioTarifa && <p className="text-body">Tarifa válida a partir del <strong>{formatFechaDia(inicioTarifa)}</strong>.</p>}
        {fechaGuardada && (
          <p className="text-body">Fecha estimada de operación: <strong>{formatFechaDia(fechaGuardada)}</strong>
            {color === "verde" ? " — ya llegó, puedes pasarla a handover." : ""}</p>
        )}
        {puedeEditar && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="fecha-estimada-operacion">Fecha estimada de operación</Label>
              <Input id="fecha-estimada-operacion" type="date" value={fecha} min={inicioTarifa ?? undefined}
                onChange={(e) => setFecha(e.target.value)} className="w-44" />
            </div>
            <Button variant="outline" disabled={!fechaEstimadaValida(fecha, inicioTarifa) || guardar.isPending}
              onClick={() => guardar.mutate()}>Guardar fecha</Button>
            <Button disabled={!puedePasar || pasar.isPending} onClick={() => pasar.mutate()}>
              {puedePasar || !inicioTarifa ? "Pasar a handover" : `Disponible a partir del ${formatFechaDia(inicioTarifa)}`}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
