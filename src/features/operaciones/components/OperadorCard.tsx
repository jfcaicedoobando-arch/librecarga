import { memo, useId, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { User, ChevronRight, Users } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import type { OperadorData, EstadoUiKey } from "@/features/operaciones/hooks";
import { ESTADOS_KEYS } from "@/features/operaciones/hooks";
import { ESTADO_COLOR, ESTADO_ICON, ESTADO_LABEL, ESTADO_TOOLTIP } from "./desempenoVisuals";
import { ClienteExpandible } from "./ClienteExpandible";
import { EmbarquesEstadoDialog } from "./EmbarquesEstadoDialog";
import { nombreDesdeEmail } from "@/lib/formatters";
import { Hint } from "@/components/shared/Hint";

const TOP_CLIENTES = 5;

export const OperadorCard = memo(function OperadorCard({ operador }: { operador: OperadorData }) {
  const totalDesglose = useMemo(
    () => ESTADOS_KEYS.reduce((s, k) => s + operador.desgloseEstados[k], 0),
    [operador]
  );

  const [estadoAbierto, setEstadoAbierto] = useState<EstadoUiKey | null>(null);
  const disparador = useRef<HTMLButtonElement>(null);

  // clientesDesglose ya viene ordenado por cantidad desc desde useOperacionesData
  const [mostrarClientes, setMostrarClientes] = useState(false);
  const clientesId = useId();
  const clientesVisibles = mostrarClientes ? operador.clientesDesglose : operador.clientesDesglose.slice(0, TOP_CLIENTES);
  const clientesRestantes = Math.max(operador.clientesDesglose.length - TOP_CLIENTES, 0);

  return (
    <div className="rounded-lg border bg-background p-4 space-y-3 hover:shadow-raised transition-shadow">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-9 w-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <User className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <Hint label={nombreDesdeEmail(operador.nombre)}>
              <p className="text-body font-semibold truncate">{nombreDesdeEmail(operador.nombre)}</p>
            </Hint>
            <p className="text-label text-muted-foreground">
              {operador.cargasActivas} {operador.cargasActivas === 1 ? "embarque activo" : "embarques activos"}
            </p>
          </div>
        </div>
        <Badge variant="outline" className="text-label shrink-0">
          {operador.clientes.length} {operador.clientes.length === 1 ? "cliente" : "clientes"}
        </Badge>
      </div>

      {/* Desglose por estado (clickeable) */}
      <div className="space-y-1.5">
        {ESTADOS_KEYS.map((estado) => {
          const count = operador.desgloseEstados[estado];
          const Icon = ESTADO_ICON[estado];
          const pct = totalDesglose > 0 ? (count / totalDesglose) * 100 : 0;
          const interactive = count > 0;
          return (
            <Hint key={estado} label={ESTADO_TOOLTIP[estado] ?? (interactive ? `Ver detalle de ${ESTADO_LABEL[estado]}` : undefined)}>
              <span className="inline-flex w-full">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!interactive}
                  onClick={(event) => {
                    disparador.current = event.currentTarget;
                    setEstadoAbierto(estado);
                  }}
                  className={`flex h-auto w-full flex-col items-stretch justify-start whitespace-normal text-left font-normal space-y-0.5 rounded-md px-1.5 py-1 -mx-1.5 transition-colors ${
                    interactive
                      ? "hover:bg-muted/60 cursor-pointer"
                      : "opacity-60 cursor-default"
                  }`}
                  aria-label={interactive ? `Ver ${count} embarques en ${ESTADO_LABEL[estado]}` : `Sin embarques en ${ESTADO_LABEL[estado]}`}
                >
                  <div className="flex items-center justify-between text-label">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <Icon className="h-3 w-3" style={{ color: ESTADO_COLOR[estado] }} />
                      {ESTADO_LABEL[estado]}
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="font-semibold tabular-nums">{count}</span>
                      {interactive && (
                        <ChevronRight className="h-3 w-3 text-muted-foreground" />
                      )}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full w-full rounded-full origin-left transition-transform duration-200 ease-out"
                      style={{
                        transform: `scaleX(${pct / 100})`,
                        backgroundColor: ESTADO_COLOR[estado],
                      }}
                    />
                  </div>
                </Button>
              </span>
            </Hint>
          );
        })}
      </div>

      {/* Clientes */}
      <div className="pt-2 border-t border-border">
        <p className="text-overline font-semibold text-muted-foreground mb-1.5">
          Clientes
        </p>
        {operador.clientesDesglose.length === 0 ? (
          <EmptyStateInline icon={Users} message="Sin clientes activos" className="py-2" />
        ) : (
          <>
            <ul id={clientesId} className="space-y-0.5 md:max-h-56 md:overflow-y-auto md:overscroll-contain">
              {clientesVisibles.map((c) => (
                <ClienteExpandible key={c.nombre} cliente={c} />
              ))}
            </ul>
            {clientesRestantes > 0 && (
              <Button type="button" variant="ghost" size="sm" className="mt-1.5 min-h-11 md:min-h-0"
                aria-expanded={mostrarClientes} aria-controls={clientesId}
                onClick={() => setMostrarClientes((valor) => !valor)}>
                {mostrarClientes
                  ? "Mostrar menos clientes"
                  : `Mostrar ${clientesRestantes} ${clientesRestantes === 1 ? "cliente más" : "clientes más"}`}
              </Button>
            )}
          </>
        )}
      </div>

      {estadoAbierto && (
        <EmbarquesEstadoDialog
          open={!!estadoAbierto}
          onOpenChange={(o) => !o && setEstadoAbierto(null)}
          onCloseAutoFocus={(event) => {
            if (!disparador.current?.isConnected) return;
            event.preventDefault();
            disparador.current.focus();
          }}
          operador={operador.nombre}
          estado={estadoAbierto}
          bucket={operador.embarquesPorEstado[estadoAbierto]}
        />
      )}
    </div>
  );
});
