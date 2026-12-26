import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TabsContent } from "@/components/ui/tabs";
import { hoyMx } from "@/lib/date/mx";
import type { useMarcarRevisadoController } from "@/features/auditoria/hooks";

interface Props {
  ctrl: ReturnType<typeof useMarcarRevisadoController>;
}

export function SnoozeTab({ ctrl }: Props) {
  const [fechaInvalida, setFechaInvalida] = useState(false);
  return (
    <TabsContent value="snooze" className="space-y-2 mt-2">
      <p className="text-body-sm text-muted-foreground">
        Pospón este hallazgo hasta una fecha. Sigue contando como pendiente en histórico,
        pero deja de mostrarse en la tabla por defecto.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor="snooze-hasta">
            Posponer hasta <span className="text-destructive">*</span>
          </Label>
          <DatePickerMx
            id="snooze-hasta"
            value={ctrl.snoozeHasta}
            onChange={ctrl.setSnoozeHasta}
            onInvalidChange={setFechaInvalida}
            min={hoyMx()}
            disabled={ctrl.cargando}
            className="w-full text-body"
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="snooze-motivo">
          Motivo <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id="snooze-motivo"
          placeholder="Por qué se pospone (ej. esperando documentación del cliente)…"
          value={ctrl.snoozeMotivo}
          onChange={(e) => ctrl.setSnoozeMotivo(e.target.value)}
          rows={2}
          maxLength={300}
          disabled={ctrl.cargando}
          className="text-body"
        />
      </div>
      <div className="flex gap-2 pt-1">
        <Button
          size="sm"
          variant="secondary"
          onClick={ctrl.handleSnooze}
          disabled={!ctrl.snoozeHasta || fechaInvalida || !ctrl.snoozeMotivo.trim() || ctrl.snoozeando}
          loading={ctrl.snoozeando}
        >
          Posponer
        </Button>
        {ctrl.snoozeActivo && (
          <Button variant="outline" size="sm" onClick={ctrl.handleQuitarSnooze} disabled={ctrl.cargando}>
            Volver a mostrar hallazgo
          </Button>
        )}
      </div>
    </TabsContent>
  );
}
