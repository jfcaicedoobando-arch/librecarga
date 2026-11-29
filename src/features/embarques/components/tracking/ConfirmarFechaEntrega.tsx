import { useState } from "react";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";

export function ConfirmarFechaEntrega({ fechaLlegada, isPending = false, confirmar, cerrar }: {
  fechaLlegada?: string;
  isPending?: boolean;
  confirmar: (fecha: string) => void | Promise<void>;
  cerrar: () => void;
}) {
  const hoy = useDiaNegocio();
  const [fecha, setFecha] = useState(hoy);
  const errorFecha = !fecha
    ? "Selecciona la fecha efectiva de entrega."
    : fecha > hoy
      ? "La fecha de entrega no puede ser futura."
      : fechaLlegada && fecha < fechaLlegada
        ? `La entrega no puede ser anterior a la llegada real (${fechaLlegada}).`
        : null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !isPending) cerrar(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Confirmar entrega</DialogTitle>
          <DialogDescription>Indica el día en que se entregó el embarque.</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(event) => { event.preventDefault(); if (!errorFecha && !isPending) void confirmar(fecha); }} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="fecha-efectiva-entrega">Fecha efectiva de entrega</Label>
            <DatePickerMx id="fecha-efectiva-entrega" value={fecha} onChange={setFecha} min={fechaLlegada} max={hoy} disabled={isPending} />
            {errorFecha && (
              <p role="alert" className="text-body-sm text-destructive">{errorFecha}</p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cerrar} disabled={isPending}>Cancelar</Button>
            <Button type="submit" disabled={Boolean(errorFecha) || isPending} loading={isPending}>
              {isPending ? "Guardando…" : "Marcar Entregado"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
