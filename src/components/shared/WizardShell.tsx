/**
 * `<WizardShell />` — shell compartido para wizards de página completa.
 *
 * Encapsula el layout común que hoy repiten `EmbarqueWizardLayout` y
 * `CotizacionWizardLayout`:
 *  - Header con botón "Volver", título y subtítulo.
 *  - `StepIndicator` clicable (sólo hacia pasos ya visitados).
 *  - Cuerpo scrollable con captura de Enter→siguiente (evita <form> ancestro
 *    por conflicto conocido entre Radix Select y React Hook Form).
 *  - Footer sticky con slot `footer` o el default Anterior/Siguiente/Guardar.
 *
 * Uso mínimo:
 * ```tsx
 * <WizardShell
 *   title="Nueva cotización"
 *   steps={STEPS}
 *   currentStep={step}
 *   onStepClick={setStep}
 *   onBack={goBack}
 *   isBusy={isPending}
 *   defaultFooter={{
 *     onPrev, onNext, onSave, saveLabel: "Guardar cotización",
 *     isLastStep: step === STEPS.length,
 *   }}
 * >
 *   {renderStep()}
 * </WizardShell>
 * ```
 *
 * Para footers custom (p. ej. "Cotizar sin desglose") pasa el prop `footer`.
 */
import { KeyboardEvent, ReactNode, useCallback, useRef } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StepIndicator } from "./StepIndicator";
import { PageHeader } from "@/components/shared/PageHeader";
import { cn } from "@/lib/utils";

export interface WizardStep {
  num: number;
  title: string;
  /** Etiqueta corta para pantallas estrechas donde el título completo no cabe. */
  shortTitle?: string;
}

export interface WizardDefaultFooterProps {
  /** Se llama al presionar el botón izquierdo (Anterior/Cancelar). */
  onPrev: () => void;
  onNext: () => void;
  onSave?: () => void;
  saveLabel: string;
  /** Etiqueta del botón izquierdo cuando `currentStep === 1`. Default: "Cancelar". */
  cancelLabel?: string;
}

interface Props {
  title: string;
  subtitle?: string;
  steps: WizardStep[];
  currentStep: number;
  /** Handler para saltar a un paso previo desde el `StepIndicator`. */
  onStepClick?: (step: number) => void;
  /** Botón "Volver" del header. */
  onBack: () => void;
  /** Deshabilita el header (back/step click) y captura de Enter. */
  isBusy?: boolean;
  /** Footer custom. Si se omite, se renderiza `defaultFooter`. */
  footer?: ReactNode;
  defaultFooter?: WizardDefaultFooterProps;
  /** Ancho máximo del contenido; embarques usa 4xl, cotización 6xl. */
  contentMaxWidth?: "4xl" | "6xl";
  children: ReactNode;
}

const MAX_W: Record<NonNullable<Props["contentMaxWidth"]>, string> = {
  "4xl": "max-w-4xl",
  "6xl": "max-w-6xl",
};

export function WizardShell({
  title,
  subtitle,
  steps,
  currentStep,
  onStepClick,
  onBack,
  isBusy = false,
  footer,
  defaultFooter,
  contentMaxWidth = "4xl",
  children,
}: Props) {
  const contentRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter") return;
    const target = e.target as HTMLElement;
    if (target.tagName === "TEXTAREA") return;
    if (target.tagName === "BUTTON") return;
    if (target.tagName === "INPUT" && (target as HTMLInputElement).type === "button") return;
    if (target.getAttribute("aria-expanded") === "true") return;
    if (target.tagName !== "INPUT" && target.tagName !== "SELECT") return;
    // EC-16 — Enter dentro de un campo de captura NO avanza de paso (antes un
    // Enter accidental saltaba el paso con datos a medias): sólo se evita el
    // submit implícito. Para avanzar hay que usar el botón "Siguiente".
    e.preventDefault();
  }, []);

  const widthClass = MAX_W[contentMaxWidth];

  return (
    // VIS-20260908-05: el margen negativo debe espejar el padding real de
    // `PageContainer` (p-4 / sm:p-6 / short:sm:p-4). Con -m-6 fijo, en
    // 1280x720 (padding 16px) el shell sobresalía 8px y aparecía scroll
    // horizontal en el contenedor principal.
    <div className="flex flex-col h-[calc(100dvh-4rem)] -m-4 sm:-m-6 short:sm:-m-4">
      <div className="flex-none border-b bg-background p-4 space-y-3">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => { if (!isBusy) onBack(); }}
            aria-label="Volver"
            disabled={isBusy}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </Button>
          {/* V-09: el título del wizard usa el mismo `PageHeader` que listados y
              detalle (misma escala `text-display`, misma separación del
              subtítulo), en lugar de un encabezado propio. */}
          <PageHeader title={title} description={subtitle} className="min-w-0 flex-1 space-y-0" />
        </div>
        <StepIndicator
          steps={steps}
          currentStep={currentStep}
          onStepClick={(s) => { if (!isBusy) onStepClick?.(s); }}
        />
      </div>

      <div onKeyDown={handleKeyDown} className="flex-1 overflow-y-auto p-4" ref={contentRef}>
        <div className={cn(widthClass, "mx-auto space-y-6")}>{children}</div>
      </div>

      <div className="flex-none border-t bg-background px-4 pt-4 pb-[max(env(safe-area-inset-bottom),1rem)]">
        <div className={cn(widthClass, "mx-auto")}>
          {footer ?? (defaultFooter ? (
            <div className="flex justify-between gap-2">
              <DefaultFooter
                {...defaultFooter}
                isBusy={isBusy}
                isFirstStep={currentStep === 1}
                isLastStep={currentStep === steps.length}
              />
            </div>
          ) : null)}
        </div>
      </div>
    </div>
  );
}

function DefaultFooter({
  onPrev,
  onNext,
  onSave,
  saveLabel,
  cancelLabel = "Cancelar",
  isBusy,
  isFirstStep,
  isLastStep,
}: WizardDefaultFooterProps & { isBusy: boolean; isFirstStep: boolean; isLastStep: boolean }) {
  return (
    <>
      <Button variant="outline" onClick={onPrev} disabled={isBusy}>
        {isFirstStep ? cancelLabel : (
          <>
            <ChevronLeft className="h-4 w-4 mr-1" aria-hidden /> Anterior
          </>
        )}
      </Button>
      <Button disabled={isBusy} loading={isBusy} onClick={isLastStep ? (onSave ?? onNext) : onNext}>
        {isBusy ? (
          "Guardando…"
        ) : isLastStep ? (
          <>
            <Save className="h-4 w-4 mr-1" aria-hidden /> {saveLabel}
          </>
        ) : (
          <>
            Siguiente <ChevronRight className="h-4 w-4 ml-1" aria-hidden />
          </>
        )}
      </Button>
    </>
  );
}

