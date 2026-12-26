/**
 * VB-36: aviso mostrado cuando se llega a /cotizaciones por el redirect de
 * /embarques/nuevo. Explica que los embarques nacen de una cotización aceptada.
 */
import { useState } from "react";
import { useLocation } from "react-router";
import { Info, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  /** ¿Hay al menos una cotización Aceptada disponible para convertir? */
  hayAceptadas?: boolean;
  /** Abre el alta de cotización (sólo si el puesto puede capturar). */
  onNuevaCotizacion?: () => void;
}

export function CotizacionesBannerOrigen({ hayAceptadas = true, onNuevaCotizacion }: Props = {}) {
  const location = useLocation();
  const [cerrado, setCerrado] = useState(false);
  const vieneDeEmbarques =
    (location.state as { origen?: string } | null)?.origen === "nuevo-embarque";
  const visible = location.pathname === "/cotizaciones" && vieneDeEmbarques && !cerrado;

  if (!visible) return null;

  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-md border border-primary/30 bg-primary/5 p-3 text-body"
    >
      <Info className="h-4 w-4 mt-0.5 shrink-0 text-primary" aria-hidden />
      <div className="flex-1 space-y-2">
        {hayAceptadas ? (
          <p>
            Los embarques se crean desde una cotización aceptada. Abre una cotización
            con estado <strong>Aceptada</strong> y usa la acción <strong>Crear embarque</strong>.
          </p>
        ) : (
          <p>
            Los embarques se crean desde una cotización aceptada. No hay cotizaciones elegibles
            en este listado. Captura o revisa una cotización y márcala como{" "}
            <strong>Aceptada</strong>; entonces podrás generar el embarque.
          </p>
        )}
        {!hayAceptadas && onNuevaCotizacion && (
          <Button type="button" size="sm" variant="outline" className="hidden md:inline-flex" onClick={onNuevaCotizacion}>
            Nueva cotización
          </Button>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11 min-w-11 md:h-6 md:w-6 md:min-h-0 md:min-w-0 p-0 shrink-0"
        aria-label="Cerrar aviso"
        onClick={() => setCerrado(true)}
      >
        <X className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );
}
