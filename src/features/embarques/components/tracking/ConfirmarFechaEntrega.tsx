import { useState } from "react";
import { CalendarCheck2 } from "lucide-react";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import type { VerificacionDocumentalPendiente } from "../../hooks/useDocsFaltantesParaEstado";
import { AvisoVerificacionDocumental } from "../tabDocumentos/AvisoVerificacionDocumental";

const FORM_ID = "form-confirmar-fecha-entrega";

export function ConfirmarFechaEntrega({ fechaLlegada, isPending = false, confirmar, cerrar, sinVerificar }: {
  fechaLlegada?: string;
  isPending?: boolean;
  confirmar: (fecha: string) => void | Promise<void>;
  cerrar: () => void;
  sinVerificar?: VerificacionDocumentalPendiente;
}) {
  const hoy = useDiaNegocio();
  const [fecha, setFecha] = useState(hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const errorFecha = !fecha
    ? "Selecciona la fecha efectiva de entrega."
    : fecha > hoy
      ? "La fecha de entrega no puede ser futura."
      : fechaLlegada && fecha < fechaLlegada
        ? `La entrega no puede ser anterior a la llegada real (${fechaLlegada}).`
        : null;
  const bloqueado = fechaInvalida || Boolean(errorFecha) || isPending || !!sinVerificar;

  return (
    <FormDialogShell
      open
      onOpenChange={(open) => { if (!open && !isPending) cerrar(); }}
      icon={CalendarCheck2}
      title="Confirmar entrega"
      description="Indica el día en que se entregó el embarque."
      size="sm"
      busy={isPending}
      isDirty={fecha !== hoy}
      formId={FORM_ID}
      onSubmit={(event) => {
        event.preventDefault();
        if (!bloqueado) void confirmar(fecha);
      }}
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={cerrar} disabled={isPending} />
          <Button type="submit" form={FORM_ID} disabled={bloqueado} loading={isPending}>
            {isPending ? "Guardando…" : "Marcar Entregado"}
          </Button>
        </>
      }
    >
      <AvisoVerificacionDocumental estado={sinVerificar} />
      <div className="space-y-1.5">
        <Label htmlFor="fecha-efectiva-entrega">Fecha efectiva de entrega</Label>
        <DatePickerMx
          id="fecha-efectiva-entrega"
          value={fecha}
          onChange={setFecha}
          onInvalidChange={setFechaInvalida}
          calendarMin={fechaLlegada}
          calendarMax={hoy}
          disabled={isPending}
          errorText={fechaInvalida ? null : errorFecha}
          className="w-full"
        />
      </div>
    </FormDialogShell>
  );
}
