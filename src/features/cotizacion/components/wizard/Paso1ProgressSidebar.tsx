import { useMemo } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { Check, Circle } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { usePaso1SectionStatus } from "@/features/cotizacion/hooks/usePaso1SectionStatus";
import { usePaso1ProgressNavigation } from "@/features/cotizacion/hooks/usePaso1ProgressNavigation";
import type { CotizacionFormValues } from "@/features/cotizacion/types";

interface SectionDef {
  id: string;
  label: string;
  done: boolean;
}

interface Props {
  /** True cuando el modo es marítimo: incluye la sección "Tarifa". */
  esMaritimo: boolean;
  /** Selector del contenedor scrollable que muestra los pasos. */
  scrollRootSelector?: string;
}

/**
 * Sidebar sticky con el avance del Paso 1 del wizard de cotización.
 * - Verde + check = sección completa.
 * - Azul + punto = sección actualmente visible en viewport.
 * - Gris + círculo = pendiente.
 *
 * En móvil se muestran los accesos a las secciones pendientes.
 */
export default function Paso1ProgressSidebar({ esMaritimo }: Props) {
  const status = usePaso1SectionStatus();
  const { control } = useFormContext<CotizacionFormValues>();
  const tipoEmbarque = useWatch({ control, name: "tipoEmbarque" });
  const esLcl = esMaritimo && tipoEmbarque === "LCL";

  const sections: SectionDef[] = useMemo(() => {
    if (esMaritimo) {
      // v13.47.2 — Mercancía antes de Tarifa; Condiciones comerciales tras Tarifa.
      // v13.299.1 — LCL: la etiqueta cambia a "Flete" (captura manual, sin tarifa vinculada).
      return [
        { id: "seccion-cliente",      label: "Cliente",                    done: status.cliente },
        { id: "seccion-operacion",    label: "Operación",                  done: status.operacion },
        { id: "seccion-ruta",         label: "Ruta",                       done: status.ruta },
        { id: "seccion-mercancia",    label: "Mercancía",                  done: status.mercancia },
        { id: "seccion-tarifa",       label: esLcl ? "Flete" : "Tarifa",   done: status.tarifa },
        { id: "seccion-condiciones",  label: "Condiciones",                done: status.condiciones },
        { id: "seccion-cierre",       label: "Cierre",                     done: status.cierre },
      ];
    }
    return [
      { id: "seccion-cliente",   label: "Cliente",   done: status.cliente },
      { id: "seccion-operacion", label: "Operación", done: status.operacion },
      { id: "seccion-ruta",      label: "Ruta",      done: status.ruta },
      { id: "seccion-mercancia", label: "Mercancía", done: status.mercancia },
      { id: "seccion-cierre",    label: "Cierre",    done: status.cierre },
    ];
  }, [status, esMaritimo, esLcl]);
  const sectionIds = useMemo(() => sections.map(({ id }) => id), [sections]);
  const { activeId, asideRef, availableHeight, navigateTo } = usePaso1ProgressNavigation(sectionIds);

  const completas = sections.filter((s) => s.done).length;
  const total = sections.length;
  const pct = Math.round((completas / total) * 100);
  // Aclara qué se cuenta en "X de Y": el denominador cambia según el modo
  // (marítimo agrega Tarifa/Flete), así que el texto lo explicita.
  const modoLabel = esMaritimo ? (esLcl ? " (marítimo LCL)" : " (marítimo)") : " (terrestre/aéreo)";
  // VF-09/VF-19: el checklist dice qué falta y por qué cambia el denominador.
  const faltantes = sections.filter((s) => !s.done);

  return (
    <>
      <details className="rounded-lg border bg-card px-3 py-2 lg:hidden">
        <summary className="cursor-pointer text-body font-medium">Qué falta ({faltantes.length})</summary>
        {faltantes.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-1">
            {faltantes.map((seccion) => (
              <li key={seccion.id}>
                <button type="button" className="rounded-md px-3 py-2 text-body-sm hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => navigateTo(seccion.id, true)}>
                  {seccion.label}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-body-sm text-muted-foreground">Todas las secciones están completas.</p>}
      </details>
      {/* El panel tiene scroll propio para mantener disponibles todas las secciones. */}
      <aside
      ref={asideRef}
      className="hidden lg:block sticky top-4 self-start w-56 shrink-0"
      style={availableHeight ? { maxHeight: `${availableHeight}px` } : undefined}
    >
      <div
        className="rounded-lg border bg-card p-4 space-y-3 overflow-y-auto"
        style={availableHeight ? { maxHeight: `${availableHeight}px` } : undefined}
      >
        <div className="space-y-1">
          <SectionHeading as="h2">Progreso del Paso 1</SectionHeading>
          <p className="text-body-sm text-muted-foreground">
            {completas} de {total} secciones completas{modoLabel}
          </p>
          <Progress value={pct} aria-label="Avance de las secciones del Paso 1" className="h-1.5" />
          {faltantes.length > 0 && (
            <p className="text-body-sm text-muted-foreground">
              Falta: {faltantes.map((s) => s.label).join(", ")}
            </p>
          )}
          <p className="text-label text-muted-foreground">
            El total de secciones varía según el modo de transporte.
          </p>
        </div>
        <nav className="space-y-1" aria-label="Secciones del Paso 1">
          {sections.map((s) => {
            const isActive = s.id === activeId;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => navigateTo(s.id)}
                // Estado accesible de "sección actual" (antes sólo era color).
                aria-current={isActive ? "true" : undefined}
                className={cn(
                  "w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-body transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                  "hover:bg-muted/60",
                  isActive && "bg-primary/10 text-primary font-medium",
                )}
              >
                {s.done ? (
                  <span className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-success/15 text-success shrink-0">
                    <Check className="h-3 w-3" />
                  </span>
                ) : (
                  <Circle
                    className={cn(
                      "h-4 w-4 shrink-0",
                      isActive ? "text-primary" : "text-muted-foreground",
                    )}
                  />
                )}
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
      </aside>
    </>
  );
}
