/**
 * Cotización aceptada con tarifa que aún no inicia: el comercial captura la
 * fecha estimada de operación y, desde el inicio de la tarifa, pasa a handover
 * manualmente. Todo se valida de nuevo en la base.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hoyMx } from "@/lib/date/mx";
import { formatFechaEs } from "@/lib/formatters/dates";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { cn } from "@/lib/utils";
import { colorBanderaHandover, fechaEstimadaValida, tarifaYaInicia } from "../../domain/handoverProgramado";
import {
  fetchInicioTarifa, LLAVE_HANDOVER_PENDIENTE, pasarAHandover, programarHandover,
} from "../../services/handoverProgramado";

interface Props {
  cotizacion: {
    id: string; estado: string; tarifa_id?: string | null;
    fecha_estimada_operacion?: string | null; handover_liberado_at?: string | null;
  };
  puedeEditar: boolean;
}

export function HandoverProgramadoCard({ cotizacion, puedeEditar }: Props) {
  const qc = useQueryClient();
  const hoy = hoyMx();
  const inicio = useQuery({
    queryKey: ["cotizacion", "inicio-tarifa", cotizacion.tarifa_id ?? null],
    queryFn: () => fetchInicioTarifa(cotizacion.tarifa_id ?? null),
    enabled: Boolean(cotizacion.tarifa_id) && cotizacion.estado === "Aceptada",
  });
  const fechaGuardada = cotizacion.fecha_estimada_operacion ?? null;
  const [fecha, setFecha] = useState(fechaGuardada ?? "");
  const refrescar = () => Promise.all([
    qc.invalidateQueries({ queryKey: ["cotizaciones"] }),
    qc.invalidateQueries({ queryKey: LLAVE_HANDOVER_PENDIENTE }),
  ]);
  const guardar = useMutation({
    mutationFn: () => programarHandover(cotizacion.id, fecha),
    onSuccess: async () => { notifySuccess(undefined, { title: "Fecha estimada de operación guardada" }); await refrescar(); },
    onError: (error) => notifyError(undefined, { title: "No se pudo guardar la fecha", error, method: "COT_PROGRAMAR_HANDOVER" }),
  });
  const pasar = useMutation({
    mutationFn: () => pasarAHandover(cotizacion.id),
    onSuccess: async () => { notifySuccess(undefined, { title: "Cotización pasada a handover" }); await refrescar(); },
    onError: (error) => notifyError(undefined, { title: "No se pudo pasar a handover", error, method: "COT_PASAR_HANDOVER" }),
  });

  if (cotizacion.estado !== "Aceptada" || cotizacion.handover_liberado_at) return null;
  const inicioTarifa = inicio.data ?? null;
  const tarifaFutura = !tarifaYaInicia(inicioTarifa, hoy);
  if (!fechaGuardada && !tarifaFutura) return null;
  const color = fechaGuardada ? colorBanderaHandover(fechaGuardada, hoy) : "amarillo";
  const puedePasar = Boolean(fechaGuardada) && !tarifaFutura;

  return (
    <Card className={cn(color === "verde" ? "border-2 border-success" : "border border-warning")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarClock className="size-5" aria-hidden />Pendiente de handover</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {inicioTarifa && <p className="text-body">Tarifa válida a partir del <strong>{formatFechaEs(inicioTarifa)}</strong>.</p>}
        {fechaGuardada && (
          <p className="text-body">Fecha estimada de operación: <strong>{formatFechaEs(fechaGuardada)}</strong>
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
              {puedePasar || !inicioTarifa ? "Pasar a handover" : `Disponible a partir del ${formatFechaEs(inicioTarifa)}`}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
