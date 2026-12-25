/**
 * Toggle unificado Embarques/Facturas para elegir la fuente del EERR.
 * Reemplaza el ToggleGroup inline del Dashboard y el Select de la página
 * EERR (auditoría Fase H, hallazgo #2 — misma preferencia, dos UIs).
 */
import { Info } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useFuenteEerr, type FuenteEERR } from "@/features/profit/hooks/useFuenteEerr";

interface Props {
  /** Etiqueta accesible para el grupo. */
  ariaLabel?: string;
  className?: string;
  /** Permite que una vista con fuente en URL sea la autoridad del control. */
  fuente?: FuenteEERR;
  onFuenteChange?: (fuente: FuenteEERR) => void;
}

export function FuenteEerrToggle({ ariaLabel = "Fuente del Estado de Resultados", className, fuente: fuenteControlada, onFuenteChange }: Props) {
  const preferencia = useFuenteEerr();
  const fuente = fuenteControlada ?? preferencia.fuente;
  const setFuente = onFuenteChange ?? preferencia.setFuente;
  return (
    <div className={`flex items-center gap-2 ${className ?? ""}`}>
      <ToggleGroup
        type="single"
        value={fuente}
        onValueChange={(v) => v && setFuente(v as FuenteEERR)}
        aria-label={ariaLabel}
      >
        <ToggleGroupItem
          value="embarques"
          aria-label="Fuente operativa (por ETA de embarque)"
        >
          Embarques
        </ToggleGroupItem>
        <ToggleGroupItem
          value="facturas"
          aria-label="Fuente devengada (facturas emitidas y CxP)"
        >
          Facturas
        </ToggleGroupItem>
      </ToggleGroup>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="¿Qué significa cada fuente?"
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <Info className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 text-body-sm space-y-2" align="end">
          <div>
            <div className="font-semibold">Embarques (Operativa)</div>
            <p className="text-muted-foreground text-label">
              Suma ventas facturadas de embarques cuya <strong>ETA</strong> cae en el mes,
              menos notas de crédito aplicadas, contra sus conceptos de costo.
              El mes lo determina la ETA, no la fecha de emisión de la factura.
              <span className="block mt-1">
                <strong>Notas de crédito:</strong> reducen la venta facturada del
                embarque. Los conceptos de venta aún no facturados no son ingreso de esta fuente.
              </span>
            </p>
          </div>
          <div>
            <div className="font-semibold">Facturas (Devengada)</div>
            <p className="text-muted-foreground text-label">
              Suma facturas emitidas <strong>menos notas de crédito aplicadas</strong>
              contra CxP recibidas en el mes. Coincide con lo contable pero puede
              diferir de la operativa por facturación diferida.
            </p>
          </div>
          <p className="text-label italic pt-1 border-t">
            Es normal que las cifras difieran; comparar ambas ayuda a detectar rezagos de facturación.
          </p>
        </PopoverContent>
      </Popover>
    </div>
  );
}
