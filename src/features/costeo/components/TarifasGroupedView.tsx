/**
 * Vista agrupada por ruta + tipo de contenedor.
 * v13.135.53: header de columnas alineado, mini-barra de vigencia,
 * micro-meta "por vencer" en header del grupo.
 */
import { useId, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/shared/Hint";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronRight, Trophy } from "lucide-react";
import { TarifaFila, TarifaColumnHeader, type FilaTarifa } from "./TarifaFila";
import { DialogRechazarTarifa } from "./DialogRechazarTarifa";
import { useAprobacionTarifa } from "../hooks/useAprobacionTarifa";
import { usd } from "../routes/CosteoTarifas.helpers";
import { buildGruposTarifas } from "../utils/tarifasAgrupacion";
import { todayLocalISO } from "@/lib/date/today";

interface TarifaRow extends FilaTarifa {
  ruta_id: string;
  tipo_contenedor_id: string;
  puerto_origen_nombre: string;
  puerto_origen_code: string | null;
  puerto_origen_country: string | null;
  puerto_destino_nombre: string;
  puerto_destino_code: string | null;
  puerto_destino_country: string | null;
  tipo_contenedor_nombre: string;
  agente_id?: string;
}

interface Props {
  tarifas: TarifaRow[];
  onEditar: (id: string) => void;
  onDuplicar: (id: string) => void;
  onEliminar: (id: string) => void;
}

export function TarifasGroupedView({ tarifas, onEditar, onDuplicar, onEliminar }: Props) {
  const grupos = useMemo(() => buildGruposTarifas(tarifas, todayLocalISO()), [tarifas]);
  const panelId = useId();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const { aprobar, rechazar, reactivar } = useAprobacionTarifa();
  const [rechazandoId, setRechazandoId] = useState<string | null>(null);
  const pending = aprobar.isPending || reactivar.isPending;
  const colapsadasVisibles = grupos.every((g) => collapsed.has(g.key));

  const toggle = (k: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  };

  const toggleTodos = () => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      const expandir = grupos.every((g) => prev.has(g.key));
      for (const { key } of grupos) {
        if (expandir) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  return (
    <div className="space-y-2">
      {grupos.length > 1 && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={toggleTodos}>
            {colapsadasVisibles ? "Expandir todos" : "Colapsar todos"}
          </Button>
        </div>
      )}
      <div className="sticky top-0 z-10 hidden bg-background rounded-md border overflow-hidden md:block">
        <TarifaColumnHeader />
      </div>
      {grupos.map((g, indice) => {
        const isCollapsed = collapsed.has(g.key);
        const idGrupo = `${panelId}-${indice}`;
        return (
          <Card key={g.key} className="overflow-hidden">
            <button
              type="button"
              onClick={() => toggle(g.key)}
              aria-expanded={!isCollapsed}
              aria-controls={idGrupo}
              className="w-full flex items-center gap-3 bg-muted/15 px-4 py-1.5 text-left transition-colors hover:bg-muted/30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isCollapsed ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
              <div className="flex-1 min-w-0">
                <div className="text-subsection">{g.rutaLabel}</div>
                {g.rutaContexto && (
                  <div className="text-label text-muted-foreground">{g.rutaContexto}</div>
                )}
                <div className="text-body-sm text-muted-foreground">
                  {g.contenedor} · {g.rows.length} {g.rows.length === 1 ? "tarifa" : "tarifas"} · {g.agentes} {g.agentes === 1 ? "agente" : "agentes"}
                  {g.porVencer > 0 && (
                    <span className="text-warning"> · {g.porVencer} por vencer</span>
                  )}
                </div>
              </div>
              {g.elegiblesCount >= 2 && g.promedio != null && g.deltaMax != null && (
                <div className="hidden md:block text-right text-label text-muted-foreground tabular-nums leading-tight mr-1">
                  <div>Promedio {usd(g.promedio)}</div>
                  <div>Δ máx {usd(g.deltaMax)}</div>
                </div>
              )}
              {g.mejor && (
                <Hint label="Menor total comparable (flete base + recargos incluidos en total) entre tarifas aprobadas, vigentes y no reemplazadas">
                  <Badge
                    className="hidden bg-success/15 text-success border-success/30 tabular-nums min-w-[150px] justify-end sm:inline-flex"
                    variant="outline"
                  >
                    <Trophy className="size-3 mr-1" />Mejor {usd(g.mejor.total_comparable)}
                  </Badge>
                </Hint>
              )}
            </button>
              <div id={idGrupo} hidden={isCollapsed} className="divide-y divide-border/60">
                {!isCollapsed && g.rows.map((t) => (
                  <TarifaFila
                    key={t.id}
                    t={t}
                    esMejor={g.mejor?.id === t.id}
                    mejorTotal={g.mejor?.total_comparable ?? null}
                    onEditar={() => onEditar(t.id)}
                    onDuplicar={() => onDuplicar(t.id)}
                    onEliminar={() => onEliminar(t.id)}
                    onAprobar={() => aprobar.mutate({ id: t.id })}
                    onRechazar={() => setRechazandoId(t.id)}
                    onReactivar={() => reactivar.mutate(t.id)}
                    pending={pending}
                  />
                ))}
              </div>
          </Card>
        );
      })}

      <DialogRechazarTarifa
        open={!!rechazandoId}
        onOpenChange={(o) => !o && setRechazandoId(null)}
        pending={rechazar.isPending}
        onConfirm={(motivo) => {
          if (!rechazandoId) return;
          rechazar.mutate(
            { id: rechazandoId, motivo },
            { onSuccess: () => setRechazandoId(null) },
          );
        }}
      />
    </div>
  );
}
