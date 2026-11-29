import { useMemo } from "react";
import { cn } from "@/lib/utils";
import {
  calcularFasesEmbarque,
  esEtaVencida,
  etiquetaSiguientePaso,
  hayFechasFueraDeOrden,
  type EmbarqueFasesInput,
  type FaseEmbarque,
} from "@/features/embarques/domain/embarqueFases";
import { FaseNodo } from "./FaseNodo";
import { AvisoFechasFueraDeOrden } from "./FasesEmbarqueAvisoFechas";
import {
  claseConector,
  estadoFaseSrLabel,
  textoFecha,
  tituloNodo,
} from "./fasesStepperHelpers";

interface Props {
  embarque: EmbarqueFasesInput;
  cotizacionCreatedAt?: string | null;
  /**
   * `compacta`: una sola fila para el tab Resumen.
   * `completa`: stepper con etiquetas y fechas para el tab Tracking.
   */
  variant?: "compacta" | "completa";
}

function useFases(embarque: EmbarqueFasesInput, cotizacionCreatedAt?: string | null) {
  return useMemo(
    () => calcularFasesEmbarque(embarque, cotizacionCreatedAt),
    [embarque, cotizacionCreatedAt],
  );
}

function StepperCompacto({ fases, enRiesgo }: { fases: FaseEmbarque[]; enRiesgo: boolean }) {
  const idxActual = Math.max(fases.findIndex((f) => f.estado === "actual"), 0);
  const actual = fases[idxActual];
  const siguiente = etiquetaSiguientePaso(fases, idxActual);
  const progreso = fases.length > 1 ? (idxActual / (fases.length - 1)) * 100 : 0;

  return (
    <div data-testid="fases-stepper" data-variant="compacta">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-body-sm uppercase tracking-wide text-muted-foreground">
            Paso {idxActual + 1} de {fases.length}
          </span>
          <span className="text-body font-semibold truncate">{actual?.label}</span>
        </div>
        {siguiente && (
          <span className="text-body-sm text-muted-foreground hidden sm:inline">
            Siguiente: <span className="text-foreground/80">{siguiente}</span>
          </span>
        )}
      </div>

      <ol aria-label="Fases del embarque" className="mt-2 flex items-center">
        {fases.map((fase, i) => (
          <li
            key={fase.id}
            aria-current={fase.estado === "actual" ? "step" : undefined}
            className="flex items-center flex-1 last:flex-none"
          >
            <span className="sr-only">
              {estadoFaseSrLabel(fase.estado)}: {fase.label}
            </span>
            <FaseNodo
              iconoId={fase.iconoId}
              estado={fase.estado}
              enRiesgo={enRiesgo}
              tamano="sm"
              titulo={tituloNodo(fase)}
            />
            {i < fases.length - 1 && (
              <div aria-hidden="true" className={cn("h-1 flex-1 mx-1 rounded-full", claseConector(fases[i + 1].estado))} />
            )}
          </li>
        ))}
      </ol>

      <div
        className="sr-only"
        role="progressbar"
        aria-label="Progreso del embarque"
        aria-valuenow={progreso}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {actual?.label} — {Math.round(progreso)}%
      </div>
    </div>
  );
}

function StepperCompleto({ fases, enRiesgo }: { fases: FaseEmbarque[]; enRiesgo: boolean }) {
  return (
    <div data-testid="fases-stepper" data-variant="completa">
      {/* Escritorio: horizontal, con scroll contenido si el ancho aprieta */}
      <div className="hidden md:block overflow-x-auto">
        <ol aria-label="Fases del embarque" className="flex items-start min-w-[640px]">
          {fases.map((fase, i) => (
            <li
              key={fase.id}
              aria-current={fase.estado === "actual" ? "step" : undefined}
              className="flex items-start flex-1 last:flex-none"
            >
              <div className="flex flex-col items-center min-w-[76px]">
                <FaseNodo
                  iconoId={fase.iconoId}
                  estado={fase.estado}
                  enRiesgo={enRiesgo}
                  titulo={tituloNodo(fase)}
                />
                <div className="text-center mt-2 px-1">
                  <p className={cn(
                    "text-body-sm",
                    fase.estado === "pendiente" ? "text-muted-foreground" : "text-foreground font-medium",
                  )}>
                    <span className="sr-only">{estadoFaseSrLabel(fase.estado)}: </span>
                    {fase.label}
                  </p>
                  <p className="text-2xs text-muted-foreground mt-0.5">{textoFecha(fase)}</p>
                </div>
              </div>
              {i < fases.length - 1 && (
                <div aria-hidden="true" className={cn("h-0.5 flex-1 mt-4 mx-1 rounded-full", claseConector(fases[i + 1].estado))} />
              )}
            </li>
          ))}
        </ol>
      </div>

      {/* Móvil: vertical */}
      <div className="md:hidden relative">
        <div aria-hidden="true" className="absolute left-[17px] top-2 bottom-2 w-0.5 bg-border" />
        <ol aria-label="Fases del embarque" className="space-y-4">
          {fases.map((fase) => (
            <li
              key={fase.id}
              aria-current={fase.estado === "actual" ? "step" : undefined}
              className="relative pl-12"
            >
              <div className="absolute left-0 top-0">
                <FaseNodo
                  iconoId={fase.iconoId}
                  estado={fase.estado}
                  enRiesgo={enRiesgo}
                  titulo={tituloNodo(fase)}
                />
              </div>
              <p className={cn(
                "text-body",
                fase.estado === "pendiente" ? "text-muted-foreground" : "text-foreground font-medium",
              )}>
                <span className="sr-only">{estadoFaseSrLabel(fase.estado)}: </span>
                {fase.label}
              </p>
              <p className="text-body-sm text-muted-foreground">{textoFecha(fase)}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/**
 * Stepper único de fases del embarque. Resumen y Tracking comparten la misma
 * fuente de verdad (`calcularFasesEmbarque`) y sólo cambian de densidad.
 */
export function FasesEmbarqueStepper({ embarque, cotizacionCreatedAt, variant = "completa" }: Props) {
  const fases = useFases(embarque, cotizacionCreatedAt);
  const enRiesgo = esEtaVencida(embarque);
  const fueraDeOrden = useMemo(() => hayFechasFueraDeOrden(fases), [fases]);

  return (
    <>
      {variant === "compacta"
        ? <StepperCompacto fases={fases} enRiesgo={enRiesgo} />
        : <StepperCompleto fases={fases} enRiesgo={enRiesgo} />}
      {fueraDeOrden && <AvisoFechasFueraDeOrden />}
    </>
  );
}
