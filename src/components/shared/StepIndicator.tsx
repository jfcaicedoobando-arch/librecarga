import { useRef, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Hint } from "@/components/shared/Hint";
import { getStepIndicatorCircleClass } from "@/lib/ui/uiMappings";

interface Step {
  title: string;
  shortTitle?: string;
  num: number;
}

interface Props {
  steps: Step[];
  currentStep: number;
  /** Paso máximo desbloqueado para saltar adelante/atrás si `onStepClick` está presente. */
  maxReachableStep?: number;
  onStepClick?: (step: number) => void;
}

function stepCircleClass(currentStep: number, stepNum: number, esAlcanzableFuturo: boolean) {
  return cn(
    "h-7 w-7 sm:h-8 sm:w-8 rounded-full flex items-center justify-center text-body-sm font-bold shrink-0 transition-colors",
    esAlcanzableFuturo
      ? "border-2 border-primary/50 bg-primary/10 text-primary"
      : getStepIndicatorCircleClass(currentStep, stepNum),
  );
}

function StepLabel({ step, isCurrent, estaAlcanzable }: { step: Step; isCurrent: boolean; estaAlcanzable: boolean }) {
  const labelClass = cn(
    "text-body-sm sm:text-body hidden md:inline whitespace-nowrap",
    isCurrent ? "font-medium text-foreground" : estaAlcanzable ? "text-foreground/80" : "text-muted-foreground",
  );
  return (
    <Hint label={step.title}>
      <span className={labelClass}>
        {step.shortTitle ? (
          <>
            <span className="inline 2xl:hidden">{step.shortTitle}</span>
            <span className="hidden 2xl:inline">{step.title}</span>
          </>
        ) : step.title}
      </span>
    </Hint>
  );
}

function StepItem({ step, currentStep, limiteAlcanzable, hasMax, onStepClick, showConnector }: {
  step: Step;
  currentStep: number;
  limiteAlcanzable: number;
  hasMax: boolean;
  onStepClick?: (step: number) => void;
  showConnector: boolean;
}) {
  const isCompleted = currentStep > step.num;
  const isCurrent = currentStep === step.num;
  const estaAlcanzable = hasMax ? step.num <= limiteAlcanzable : step.num <= currentStep;
  const canJump = !!onStepClick && estaAlcanzable && !isCurrent;
  const esAlcanzableFuturo = !isCompleted && !isCurrent && estaAlcanzable;

  const content = (
    <>
      <span className={stepCircleClass(currentStep, step.num, esAlcanzableFuturo)} aria-current={isCurrent ? "step" : undefined}>
        {isCompleted ? <Check className="size-4" aria-hidden /> : step.num}
      </span>
      <StepLabel step={step} isCurrent={isCurrent} estaAlcanzable={estaAlcanzable} />
    </>
  );

  return (
    <li className="flex items-center flex-1 min-w-fit">
      {canJump ? (
        <button
          type="button"
          onClick={() => onStepClick?.(step.num)}
          className="flex items-center gap-2 rounded-md p-0.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring hover:opacity-85"
          aria-label={`Ir al paso ${step.num}: ${step.title}`}
        >
          {content}
        </button>
      ) : (
        <div
          className={cn("flex items-center gap-2", !estaAlcanzable && "opacity-65")}
          aria-disabled={!estaAlcanzable && !isCurrent ? true : undefined}
          aria-label={isCurrent ? `Paso actual ${step.num}: ${step.title}` : undefined}
        >
          {content}
        </div>
      )}
      {showConnector && (
        <div className={cn("flex-1 h-px mx-2 sm:mx-3 min-w-[12px]", isCompleted ? "bg-success" : "bg-border")} aria-hidden />
      )}
    </li>
  );
}

export function StepIndicator({ steps, currentStep, maxReachableStep, onStepClick }: Props) {
  const listRef = useRef<HTMLOListElement>(null);
  const current = steps.find((step) => step.num === currentStep);
  const limiteAlcanzable = maxReachableStep != null ? Math.max(currentStep, maxReachableStep) : currentStep;

  const moverFoco = (e: KeyboardEvent<HTMLOListElement>) => {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key) || !listRef.current) return;
    const botones = Array.from(listRef.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    if (botones.length === 0) return;
    const idx = botones.indexOf(document.activeElement as HTMLButtonElement);
    if (idx === -1 && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const destino =
      e.key === "Home" ? 0
      : e.key === "End" ? botones.length - 1
      : (e.key === "ArrowRight" || e.key === "ArrowDown")
        ? (idx + 1) % botones.length
        : (idx - 1 + botones.length) % botones.length;
    botones[destino]?.focus();
  };

  return (
    <div>
      {current && (
        <p className="mb-2 text-body-sm font-medium md:hidden">
          Paso {currentStep} de {steps.length} · {current.title}
        </p>
      )}
      <ol
        ref={listRef}
        onKeyDown={moverFoco}
        className="flex items-center gap-1 sm:gap-2 overflow-x-auto list-none p-0 m-0"
        aria-label="Progreso del asistente"
      >
        {steps.map((step, i) => (
          <StepItem
            key={step.num}
            step={step}
            currentStep={currentStep}
            limiteAlcanzable={limiteAlcanzable}
            hasMax={maxReachableStep != null}
            onStepClick={onStepClick}
            showConnector={i < steps.length - 1}
          />
        ))}
      </ol>
    </div>
  );
}
