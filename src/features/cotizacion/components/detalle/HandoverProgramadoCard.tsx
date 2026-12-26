import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { formatFechaDia } from "@/lib/formatters/dates";
import { cn } from "@/lib/utils";
import { fechaEstimadaValida, tarifaYaInicia } from "../../domain/handoverProgramado";
import { useHandoverProgramado, type CotizacionProgramada } from "../../hooks/useHandoverProgramado";
import { hoyMx } from "@/lib/date/mx";

interface Props {
  cotizacion: CotizacionProgramada;
  puedeEditar: boolean;
}

export function HandoverProgramadoCard(props: Props) {
  return <Programacion key={props.cotizacion.id} {...props} />;
}

function Programacion({ cotizacion, puedeEditar }: Props) {
  const datos = useHandoverProgramado(cotizacion);
  if (!datos) return null;
  const { estado, fechaGuardada, inicioTarifa, color, puedePasar } = datos;
  if (estado.isError) return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-body-sm">
      No se pudo verificar la vigencia y el estado del handover.
      <Button variant="outline" size="sm" loading={estado.isFetching} onClick={() => void estado.refetch()}>Reintentar</Button>
    </div>
  );
  if (estado.isPending) return <p role="status">Verificando el handover…</p>;
  return (
    <Card className={cn(color === "verde" ? "border-2 border-success" : "border border-warning")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarClock className="size-5" aria-hidden />Pendiente de handover</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {inicioTarifa && <p className="text-body">Tarifa válida a partir del <strong>{formatFechaDia(inicioTarifa)}</strong>.</p>}
        {fechaGuardada && (
          <p className="text-body">Fecha estimada de operación: <strong>{formatFechaDia(fechaGuardada)}</strong>
            {color === "verde" && puedePasar ? " — ya llegó, puedes pasarla a handover." : ""}</p>
        )}
        <p className="text-body-sm">Para crear el embarque, primero hay que pasar la cotización a handover.</p>
        {puedeEditar && <Editor datos={datos} />}
      </CardContent>
    </Card>
  );
}

function Editor({ datos }: { datos: NonNullable<ReturnType<typeof useHandoverProgramado>> }) {
  const { fecha, setFecha, inicioTarifa, puedePasar, guardar, pasar, conflicto, descartar } = datos;
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const ocupado = guardar.isPending || pasar.isPending || datos.estado.isFetching;
  return (
    <div className="flex flex-wrap items-end gap-2">
      {conflicto && (
        <div role="alert" className="w-full space-x-2">
          La fecha guardada cambió. Tu captura sigue visible. Revisa la nueva fecha antes de editar.
          <Button variant="outline" size="sm" onClick={descartar}>Usar fecha guardada</Button>
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor="fecha-estimada-operacion">Fecha estimada de operación</Label>
        <DatePickerMx id="fecha-estimada-operacion" value={fecha} min={inicioTarifa ?? undefined}
          disabled={ocupado || conflicto} onChange={setFecha} onInvalidChange={setFechaInvalida} className="w-full sm:w-48 md:w-44" />
      </div>
      <Button variant="outline" disabled={ocupado || conflicto || fechaInvalida || !fechaEstimadaValida(fecha, inicioTarifa)}
        onClick={() => guardar.mutate()}>Guardar fecha</Button>
      <Button disabled={ocupado || !puedePasar} onClick={() => pasar.mutate()}>
        {inicioTarifa && !tarifaYaInicia(inicioTarifa, hoyMx()) ? `Disponible a partir del ${formatFechaDia(inicioTarifa)}` : "Pasar a handover"}
      </Button>
    </div>
  );
}
