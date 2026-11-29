import { Button } from "@/components/ui/button";
import { Save, ChevronRight, ChevronLeft, AlertTriangle, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface Props {
  currentStep: number;
  isPending: boolean;
  saveLabel: string;
  onBack: () => void;
  onNext: () => void;
  onSave: () => void;
  /** Atajo Paso 1: cotizar sin desglose de costos (salta al Paso 3). */
  onCotizarSinDesglose?: () => void;
  /** Si true, deshabilita ambos botones (validación/guardado en curso). */
  isProcessing?: boolean;
  /** Role gate (Pack D): sólo gerencia/admin puede ver el atajo destructivo. */
  canSkipCostos?: boolean;
  guardarBorradorAlContinuar?: boolean;
  lastSavedAt?: number | null;
}

function BotonPrincipalWizard({
  currentStep,
  busy,
  saveLabel,
  siguienteLabel,
  onNext,
  onSave,
}: {
  currentStep: number;
  busy: boolean;
  saveLabel: string;
  siguienteLabel: string;
  onNext: () => void;
  onSave: () => void;
}) {
  const esUltimoPaso = currentStep === 4;
  const label = esUltimoPaso ? saveLabel : siguienteLabel;
  return (
    <TooltipProvider delayDuration={400}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            disabled={busy}
            loading={busy}
            onClick={() => { if (currentStep < 4) onNext(); else onSave(); }}
          >
            {busy
              ? (esUltimoPaso ? "Guardando…" : "Procesando…")
              : esUltimoPaso
                ? <><Save className="h-4 w-4 mr-1" /> {label}</>
                : <>{label} <ChevronRight className="h-4 w-4 ml-1" /></>}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-body-sm">
          <span className="font-medium">{esUltimoPaso ? "Guardar" : siguienteLabel}</span>
          <kbd className="ml-2 rounded bg-muted px-1.5 py-0.5 text-label font-mono">Ctrl</kbd>
          <span className="mx-0.5 text-label">+</span>
          <kbd className="rounded bg-muted px-1.5 py-0.5 text-label font-mono">↵</kbd>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function CotizacionWizardFooter({
  currentStep,
  isPending,
  saveLabel,
  onBack,
  onNext,
  onSave,
  onCotizarSinDesglose,
  isProcessing = false,
  canSkipCostos = false,
  guardarBorradorAlContinuar = false,
  lastSavedAt = null,
}: Props) {
  const busy = isPending || isProcessing;
  const siguienteLabel = guardarBorradorAlContinuar && currentStep === 1
    ? "Guardar borrador y continuar"
    : "Siguiente";
  // v13.293.0 (P0): "Cotizar sin desglose" ya no compite con "Siguiente".
  // Se relega a un menú "Más acciones" para bajar riesgo de click accidental.
  const mostrarMenuMas = currentStep === 1 && !!onCotizarSinDesglose && canSkipCostos;
  const horaGuardado = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })
    : null;
  return (
    // VIS-CE-251-03: marcador para que el panel de progreso calcule su
    // altura útil real (el pie se superponía a la sección «Cierre»).
    <div data-wizard-footer className="flex flex-wrap gap-2 justify-between items-center">
      <div className="flex items-center gap-3">
        <Button variant="outline" onClick={onBack} disabled={busy}>
          {currentStep === 1
            ? "Cancelar"
            : <><ChevronLeft className="h-4 w-4 mr-1" /> Anterior</>}
        </Button>
        {horaGuardado && (
          <span role="status" className="hidden sm:inline text-body-sm text-muted-foreground tabular-nums">
            Borrador guardado · {horaGuardado}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        {mostrarMenuMas && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" disabled={busy} aria-label="Más acciones">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem
                onClick={onCotizarSinDesglose}
                disabled={busy}
                className="text-destructive focus:text-destructive focus:bg-destructive/10"
              >
                <AlertTriangle className="h-4 w-4 mr-2" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">Cotizar sin desglose</span>
                  <span className="text-body-sm text-muted-foreground">
                    Salta al paso 3. El embarque quedará bloqueado hasta cargar costos.
                  </span>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <BotonPrincipalWizard
          currentStep={currentStep}
          busy={busy}
          saveLabel={saveLabel}
          siguienteLabel={siguienteLabel}
          onNext={onNext}
          onSave={onSave}
        />
      </div>
    </div>
  );
}
