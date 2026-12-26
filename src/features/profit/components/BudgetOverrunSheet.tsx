/**
 * Fase J · Drilldown lateral desde el KPI "Cumplim. presupuesto".
 * Muestra las categorías con cumplimiento >110% con una barra de progreso
 * clampada a 100% (los excesos se comunican con un badge aparte para no
 * distorsionar la escala visual).
 */
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatPercent } from "@/lib/formatters/numbers";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { presupuestoVsRealHref, type FilaVsReal } from "@/features/presupuesto/services";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  filas: FilaVsReal[];
  periodo: string;
}

/** Tono según severidad del cumplimiento — verde ≤100, ámbar 100–110, rojo >110. */
function toneFor(pct: number): { bar: string; badge: "secondary" | "default" | "destructive" } {
  if (pct > 110) return { bar: "bg-destructive", badge: "destructive" };
  if (pct > 100) return { bar: "bg-warning", badge: "default" };
  return { bar: "bg-success", badge: "secondary" };
}

function BarraCumplimiento({ pct }: { pct: number }) {
  const tono = toneFor(pct);
  const scale = Math.min(1, Math.max(0, pct / 100));
  return (
    <div className="h-2 rounded bg-muted overflow-hidden" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cn("h-full origin-left transition-transform duration-200 ease-out", tono.bar)}
        style={{ transform: `scaleX(${scale})` }}
      />
    </div>
  );
}

export function BudgetOverrunSheet({ open, onOpenChange, filas, periodo }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto overscroll-contain" data-testid="budget-overrun-sheet">
        <SheetHeader>
          <SheetTitle>Categorías fuera de presupuesto</SheetTitle>
          <SheetDescription>
            Categorías con cumplimiento &gt; 110% en {periodo}. Enfócate en éstas primero.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 space-y-3">
          {filas.length === 0 ? (
            <EmptyStateInline
              icon={CheckCircle2}
              message="Ninguna categoría excede el 110% este mes."
            />
          ) : (
            <ul className="space-y-3">
              {filas.map((f) => {
                const tono = toneFor(f.cumplimiento_pct);
                return (
                  <li key={f.categoria_id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-body-sm">
                      <span className="font-medium truncate">{f.categoria_nombre}</span>
                      <Badge variant={tono.badge} className="shrink-0 tabular-nums">
                        {formatPercent(f.cumplimiento_pct, 0)}
                      </Badge>
                    </div>
                    <BarraCumplimiento pct={f.cumplimiento_pct} />
                    <div className="flex items-center justify-between text-label text-muted-foreground tabular-nums">
                      <span>
                        {formatCurrency(f.real_mxn, "MXN")} / {formatCurrency(f.presupuesto_mxn, "MXN")}
                      </span>
                      <span className="font-medium text-destructive">
                        +{formatCurrency(f.variacion_mxn, "MXN")}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="mt-6">
          <Button variant="outline" className="w-full" asChild>
            <Link to={presupuestoVsRealHref(periodo)} onClick={() => onOpenChange(false)}>
              <ExternalLink className="h-4 w-4 mr-2" aria-hidden />
              Ver presupuesto completo
            </Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
