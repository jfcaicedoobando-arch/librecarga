import { Fragment, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DetailTabLabel } from "@/components/shared/DetailTabLabel";
import { Hint } from "@/components/shared/Hint";
import { getStatusVisual } from "@/lib/status/statusRegistry";
import { labelEstadoEmbarque } from "@/features/embarques/constants/estadoEmbarqueLabels";
import { cn } from "@/lib/utils";
import { TABS_FINANCIERAS_RESTRINGIDAS_EMBARQUE } from "@/lib/access/permissionMatrix.finanzas";

const TABS = [
  { value: "resumen", label: "Resumen", group: "operacion" },
  { value: "tracking", label: "Tracking", group: "operacion" },
  { value: "almacenaje", label: "Almacenaje", group: "operacion" },
  { value: "documentos", label: "Documentos", group: "operacion" },
  { value: "costos", label: "Costos", group: "finanzas" },
  { value: "garantias", label: "Demoras y Garantías", group: "finanzas" },
  { value: "seguros", label: "Seguros", group: "finanzas" },
  { value: "facturacion", label: "Proforma", group: "finanzas" },
  { value: "conciliacion", label: "Conciliación", group: "finanzas" },
  { value: "pnl", label: "Utilidad", group: "finanzas" },
  { value: "cierre", label: "Cierre", group: "cierre" },
  { value: "notas", label: "Notas y actividad", group: "cierre" },
] as const;

export type EmbarqueTabValue = (typeof TABS)[number]["value"];

interface Props {
  mostrarGarantias?: boolean;
  mostrarAlmacenaje?: boolean;
  mostrarTabsFinancieras?: boolean;
  soloHistorico?: boolean;
  folio?: string;
  estadoVisual?: string;
  pendientes?: Partial<Record<EmbarqueTabValue, number>>;
}

/**
 * Barra sticky de pestañas del detalle de embarque (11 pestañas en grupos
 * Operación | Finanzas | Cierre). Mantiene folio y estatus visibles al hacer
 * scroll, degradados y flechas de desplazamiento accesibles (`aria-label`).
 */
function ScrollArrow({ dir, onClick }: { dir: "left" | "right"; onClick: () => void }) {
  const Icon = dir === "left" ? ChevronLeft : ChevronRight;
  return (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      aria-label={dir === "left" ? "Desplazar pestañas hacia la izquierda" : "Desplazar pestañas hacia la derecha"}
      onClick={onClick}
      className="min-h-11 min-w-11 shrink-0 rounded-full shadow-raised md:h-7 md:w-7 md:min-h-0 md:min-w-0 lg:hidden"
    >
      <Icon className="size-4" />
    </Button>
  );
}

export function EmbarqueDetalleTabsBar({
  mostrarGarantias = true, mostrarAlmacenaje = false, mostrarTabsFinancieras = true, soloHistorico = false, folio, estadoVisual, pendientes,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const updateScrollState = () => {
      setCanScrollLeft(el.scrollLeft > 4);
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };

    // TABS-UX-03 (P2-5): la pestaña activa quedaba tapada por la flecha/fade
    // derecha al terminar la carga asíncrona (cambia el ancho del contenedor).
    // Se desplaza en el eje horizontal SOLO lo necesario, con margen para la
    // flecha, sin `scrollIntoView` (provoca salto vertical) y sin reintentos
    // en bucle: el propio `scroll` recalcula el estado de las flechas.
    const MARGEN = 40;
    const asegurarActivaVisible = () => {
      const activa = el.querySelector<HTMLElement>('[data-state="active"]');
      if (!activa) return;
      const inicio = activa.offsetLeft - MARGEN;
      const fin = activa.offsetLeft + activa.offsetWidth + MARGEN;
      if (inicio < el.scrollLeft) el.scrollLeft = Math.max(inicio, 0);
      else if (fin > el.scrollLeft + el.clientWidth) el.scrollLeft = fin - el.clientWidth;
    };

    const actualizar = () => {
      asegurarActivaVisible();
      updateScrollState();
    };

    actualizar();
    el.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", actualizar);
    // TABS-UX-02: el ancho también cambia al colapsar el sidebar o al cargar
    // la tipografía, sin que dispare `resize` en window.
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(actualizar) : null;
    ro?.observe(el);
    // La pestaña activa cambia por clic o por la URL: observamos `data-state`
    // en lugar de re-suscribir el efecto en cada render.
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(asegurarActivaVisible)
        : null;
    mo?.observe(el, { attributes: true, subtree: true, attributeFilter: ["data-state"] });
    return () => {
      el.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", actualizar);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [mostrarGarantias]);

  const scrollBy = (delta: number) => scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });


  const visibleTabs = TABS.filter((tab) =>
    (tab.value !== "garantias" || mostrarGarantias) &&
    (tab.value !== "almacenaje" || mostrarAlmacenaje) &&
    (mostrarTabsFinancieras || !TABS_FINANCIERAS_RESTRINGIDAS_EMBARQUE.has(tab.value)),
  );
  const maskClass = canScrollLeft && canScrollRight
    ? "[mask-image:linear-gradient(to_right,transparent_0,black_24px,black_calc(100%_-_24px),transparent_100%)]"
    : canScrollLeft
      ? "[mask-image:linear-gradient(to_right,transparent_0,black_24px,black_100%)]"
      : canScrollRight
        ? "[mask-image:linear-gradient(to_right,black_0,black_calc(100%_-_24px),transparent_100%)]"
        : "";

  return (
    <div
      data-testid="embarque-sticky-tabs-bar"
      className="sticky top-0 z-20 -mx-4 border-b border-border/70 bg-background/95 px-4 py-2 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6"
    >
      <div className="flex flex-col gap-1.5 lg:flex-row lg:items-center lg:gap-3">
        {(folio || estadoVisual) && (
          <div className="flex shrink-0 items-center gap-2 lg:border-r lg:border-border/70 lg:pr-3">
            {folio && (
              <Hint label={folio}>
                <span className="max-w-[180px] truncate font-mono text-body-sm font-semibold text-foreground">{folio}</span>
              </Hint>
            )}
            {estadoVisual && (
              <Badge className={cn("shrink-0 px-2 py-0.5 text-label font-medium", getStatusVisual("embarque", estadoVisual).badgeClass)}>
                {labelEstadoEmbarque(estadoVisual)}
              </Badge>
            )}
          </div>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {canScrollLeft && <ScrollArrow dir="left" onClick={() => scrollBy(-160)} />}
          <div
            ref={scrollRef}
            className={cn("min-w-0 flex-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden lg:overflow-visible", maskClass, "lg:[mask-image:none]")}
          >
            <TabsList className="inline-flex w-max flex-nowrap gap-1 lg:flex lg:h-auto lg:w-full lg:flex-wrap lg:justify-start" data-testid="embarque-detalle-tabs">
              {visibleTabs.map((tab, idx) => {
                const showDivider = idx > 0 && visibleTabs[idx - 1].group !== tab.group;
                const label = tab.value === "garantias" && soloHistorico ? "Histórico marítimo" : tab.label;
                return (
                  <Fragment key={tab.value}>
                    {showDivider && <span role="separator" aria-orientation="vertical" className="mx-1 h-4 w-px shrink-0 self-center bg-border/80" />}
                    <TabsTrigger value={tab.value} data-testid={`tab-${tab.value}`} data-tab-group={tab.group} className="whitespace-nowrap">
                      <DetailTabLabel count={pendientes?.[tab.value]} tone="warning">{label}</DetailTabLabel>
                    </TabsTrigger>
                  </Fragment>
                );
              })}
            </TabsList>
          </div>
          {canScrollRight && <ScrollArrow dir="right" onClick={() => scrollBy(160)} />}
        </div>
      </div>
    </div>
  );
}
