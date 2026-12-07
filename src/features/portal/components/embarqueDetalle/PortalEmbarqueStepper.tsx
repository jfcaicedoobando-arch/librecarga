/**
 * Stepper de progreso de embarque.
 * - Desktop (sm+): horizontal con línea de progreso.
 * - Mobile (<sm): vertical con línea izquierda, labels completos legibles.
 */
import { Card, CardContent } from "@/components/ui/card";
import { formatDate } from "@/lib/formatters";
import { useIsMobile } from "@/hooks/shared";
import type { LucideIcon } from "lucide-react";

export interface ProgressStep {
  key: string;
  label: string;
  /** v13.681.0 · UI-3: icono Lucide (ya no emojis). */
  icon: LucideIcon;
}

interface Props {
  progressSteps: ProgressStep[];
  currentStepIndex: number;
  diasParaEta: number | null;
  eta?: string | null;
}

export function PortalEmbarqueStepper({ progressSteps, currentStepIndex, diasParaEta, eta }: Props) {
  const isMobile = useIsMobile();
  const lastIdx = Math.max(0, progressSteps.length - 1);
  const progressRatio = lastIdx === 0 ? 0 : Math.min(1, currentStepIndex / lastIdx);

  return (
    <Card className="overflow-hidden" role="region" aria-label="Progreso del embarque">
      <CardContent className="p-4 sm:p-6">
        {isMobile ? (
          <div className="relative">
            <span aria-hidden="true" className="absolute left-7 top-2 bottom-2 w-0.5 bg-border" />
            <span
              aria-hidden="true"
              className="absolute left-7 top-2 bottom-2 w-0.5 bg-accent origin-top transition-transform duration-200 ease-out"
              style={{ transform: `scaleY(${progressRatio})` }}
            />
            <ol className="relative space-y-4 pl-2">

            {progressSteps.map((step, i) => {
              const isCompleted = i < currentStepIndex;
              const isCurrent = i === currentStepIndex;
              const Icon = step.icon;
              const statusSr = isCompleted ? "Completado" : isCurrent ? "Paso actual" : "Pendiente";
              return (
                <li
                  key={step.key}
                  aria-current={isCurrent ? "step" : undefined}
                  className="flex items-center gap-3 relative"
                >
                  <div
                    aria-hidden="true"
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-body border-2 shrink-0 z-10 transition-colors ${
                      isCompleted
                        ? "bg-accent border-accent text-accent-foreground"
                        : isCurrent
                        ? "bg-accent/15 border-accent text-accent ring-4 ring-accent/20"
                        : "bg-card border-border text-muted-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className={`text-body ${
                        isCurrent
                          ? "font-semibold text-foreground"
                          : isCompleted
                          ? "font-medium text-foreground"
                          : "font-medium text-muted-foreground"
                      }`}
                    >
                      {step.label}
                    </span>
                    {isCurrent && (
                      <span className="text-label font-medium text-accent bg-accent/10 px-2 py-0.5 rounded-full">
                        Actual
                      </span>
                    )}
                    <span className="sr-only">({statusSr})</span>
                  </div>
                </li>
              );
            })}
            </ol>
          </div>
        ) : (
          <div className="relative">
            <div aria-hidden="true" className="absolute top-5 left-0 right-0 h-0.5 bg-border" />
            <div
              aria-hidden="true"
              className="absolute top-5 left-0 right-0 h-0.5 bg-accent origin-left transition-transform duration-200 ease-out"
              style={{ transform: `scaleX(${progressRatio})` }}
            />
            <ol className="flex items-start justify-between relative">
            {progressSteps.map((step, i) => {
              const isCompleted = i < currentStepIndex;
              const isCurrent = i === currentStepIndex;
              const Icon = step.icon;
              const statusSr = isCompleted ? "Completado" : isCurrent ? "Paso actual" : "Pendiente";
              return (
                <li
                  key={step.key}
                  aria-current={isCurrent ? "step" : undefined}
                  className="flex flex-col items-center relative z-10 flex-1 px-1"
                >
                  <div
                    aria-hidden="true"
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-body border-2 transition-colors ${
                      isCompleted
                        ? "bg-accent border-accent text-accent-foreground"
                        : isCurrent
                        ? "bg-accent/15 border-accent text-accent ring-4 ring-accent/20"
                        : "bg-card border-border text-muted-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span
                    className={`text-label mt-2 text-center leading-tight ${
                      isCurrent
                        ? "font-semibold text-foreground"
                        : isCompleted
                        ? "font-medium text-foreground"
                        : "font-medium text-muted-foreground"
                    }`}
                  >
                    {step.label}
                  </span>
                  <span className="sr-only">({statusSr})</span>
                </li>
              );
            })}
            </ol>
          </div>
        )}

        {diasParaEta !== null && diasParaEta > 0 && (
          <div className="mt-4 pt-3 border-t text-center">
            <p className="text-body-sm text-muted-foreground tabular-nums">
              Llegada estimada en{" "}
              <span className="font-semibold text-accent">
                {diasParaEta} día{diasParaEta !== 1 ? "s" : ""}
              </span>
              {eta && <span> ({formatDate(eta, "dd 'de' MMMM")})</span>}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
