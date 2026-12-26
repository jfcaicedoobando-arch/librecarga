/**
 * Fila "Programación de pago" para el detalle de una factura de proveedor.
 * Permite a Tesorería fijar (o limpiar) `fecha_programada_pago`.
 * Se aisla del `InfoFacturaSection` para respetar el límite de 200 líneas.
 * v13.188.0 — Ola 2 · Item 2.
 */
import { useState, useEffect } from "react";
import { CalendarClock, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useProgramarPagoProveedor } from "@/features/cxp/hooks/useProgramarPagoProveedor";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { formatFechaEs } from "@/lib/formatters";

interface Props {
  facturaId: string;
  fechaProgramada: string | null;
  yaSaldada: boolean;
  /** La bandeja de Tesorería enlaza directamente esta captura de fecha. */
  autoFocus?: boolean;
}

function formatoLocal(iso: string | null): string {
  if (!iso) return "";
  return iso; // yyyy-mm-dd (formato ISO date-only)
}

function formatoBonito(iso: string | null): string | null {
  if (!iso) return null;
  return formatFechaEs(iso, { day: "2-digit", month: "short", year: "numeric" });
}

export function ProgramacionPagoRow({ facturaId, fechaProgramada, yaSaldada, autoFocus = false }: Props) {
  const [valor, setValor] = useState<string>(formatoLocal(fechaProgramada));
  const [fechaInvalida, setFechaInvalida] = useState(false);
  useEffect(() => setValor(formatoLocal(fechaProgramada)), [fechaProgramada]);

  const prog = useProgramarPagoProveedor();
  const bonita = formatoBonito(fechaProgramada);
  const dirty = valor !== formatoLocal(fechaProgramada);

  return (
    <div id="programacion-pago" className="mt-3 pt-3 border-t scroll-mt-4">
      <div className="flex items-center gap-2 mb-2">
        <CalendarClock className="size-4 text-muted-foreground" />
        <span className="text-overline font-medium">
          Programación de pago
        </span>
        {bonita && !yaSaldada && (
          <Badge variant="secondary" className="text-label">Programada · {bonita}</Badge>
        )}
        {yaSaldada && (
          <Badge variant="outline" className="text-label">Pagada</Badge>
        )}
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <DatePickerMx
          aria-label="Fecha programada de pago"
          autoFocus={autoFocus}
          value={valor}
          onChange={setValor}
          onInvalidChange={setFechaInvalida}
          disabled={yaSaldada || prog.isPending}
          className="w-full sm:w-44 text-body-sm"
        />
        <Button
          type="button"
          size="sm"
          className="h-8"
          disabled={yaSaldada || prog.isPending || !dirty || !valor || fechaInvalida}
          loading={prog.isPending}
          onClick={() => prog.mutate({ facturaId, fecha: valor })}
        >
          Guardar
        </Button>
        {fechaProgramada && !yaSaldada && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-muted-foreground"
            disabled={prog.isPending}
            onClick={() => prog.mutate({ facturaId, fecha: null })}
          >
            <X className="h-3 w-3 mr-1" /> Quitar
          </Button>
        )}
      </div>
    </div>
  );
}
