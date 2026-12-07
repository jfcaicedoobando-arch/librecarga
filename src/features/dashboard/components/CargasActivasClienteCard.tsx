import { StatusBadge } from "@/components/shared/StatusBadge";
import { memo } from "react";
import { useNavigate } from "react-router";
import { Ship } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { EstadoFiltro } from "@/features/dashboard/hooks";
import { activableConTeclado, FOCUS_RING } from "@/lib/ui/keyboardActivation";

export interface CargaCliente {
  clienteId: string;
  clienteNombre: string;
  total: number;
  desglose: Partial<Record<EstadoFiltro, number>>;
}

interface Props {
  data: CargaCliente[];
  isLoading: boolean;
  totalActivosGlobal: number;
}

const ESTADOS_ORDEN: EstadoFiltro[] = [
  "En Tránsito",
  "Confirmado",
  "Arribo",
  "En Aduana",
  "Entregado",
];

const ESTADOS_TEXTO = ESTADOS_ORDEN.join(" · ");
const ABRIR_FICHA = "Abrir ficha del cliente";

function sumDesglose(desglose: CargaCliente["desglose"]): number {
  return ESTADOS_ORDEN.reduce((acc, est) => acc + (desglose?.[est] ?? 0), 0);
}

interface FilaProps {
  cliente: CargaCliente & { totalVisible: number };
  totalActivosGlobal: number;
  onClick: () => void;
}

function FilaCliente({ cliente: c, totalActivosGlobal, onClick }: FilaProps) {
  const hasGlobal = totalActivosGlobal > 0;
  const pct = hasGlobal ? (c.totalVisible / totalActivosGlobal) * 100 : 0;
  const pctRedondeado = Math.round(pct);
  const etiquetaGlobal = totalActivosGlobal === 1 ? "embarque activo" : "embarques activos";
  const resumen = hasGlobal
    ? `${c.totalVisible} de ${totalActivosGlobal} ${etiquetaGlobal}, ${pctRedondeado} por ciento del total`
    : `${c.totalVisible} ${c.totalVisible === 1 ? "embarque activo" : "embarques activos"}`;

  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <div
          {...activableConTeclado(onClick)}
          aria-label={`${ABRIR_FICHA}: ${c.clienteNombre}. ${resumen}`}
          className={`flex items-center gap-3 px-3 py-2.5 rounded-md cursor-pointer hover:bg-primary/5 transition-colors group ${FOCUS_RING}`}
        >
          {/* Total — big number (suma exacta de los chips) */}
          <span className="text-kpi tabular-nums min-w-[2.5rem] text-right text-foreground">
            {c.totalVisible}
          </span>

          {/* Client name + chips */}
          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-body font-medium truncate text-foreground group-hover:text-primary transition-colors">
              {c.clienteNombre}
            </p>
            <div className="flex flex-wrap gap-1">
              {ESTADOS_ORDEN.map((est) => {
                const count = c.desglose?.[est];
                if (!count) return null;
                return (
                  <StatusBadge
                    key={est}
                    domain="embarque"
                    status={est}
                    label={`${count} ${est}`}
                    className="text-label px-1.5 py-0 leading-4"
                  />
                );
              })}
            </div>
            <span className="block text-label font-medium text-primary">{ABRIR_FICHA}</span>
          </div>

          {/* Proportion bar — % sobre el total activo de TODOS los clientes */}
          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <div className="w-24 h-2.5 rounded-full bg-secondary border border-border/40 overflow-hidden">
              {hasGlobal ? (
                <div
                  className="h-full rounded-full bg-primary origin-left transition-transform duration-200 ease-out"
                  style={{ transform: `scaleX(${Math.min(1, Math.max(0, pct / 100))})` }}
                />
              ) : null}
            </div>
            <span className="text-label text-muted-foreground tabular-nums whitespace-nowrap text-right">
              {hasGlobal ? (
                <>
                  {pctRedondeado}%<span className="hidden md:inline"> del total</span>
                </>
              ) : (
                "—"
              )}
            </span>
          </div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" align="end" collisionPadding={16} className="max-w-xs">
        <p className="font-semibold mb-1">{c.clienteNombre}</p>
        {hasGlobal ? (
          <p className="text-body-sm">
            <span className="font-medium">{c.totalVisible}</span> de{" "}
            <span className="font-medium">{totalActivosGlobal}</span> {etiquetaGlobal}{" "}
            <span className="text-muted-foreground">({pctRedondeado}% del total de tu organización)</span>
          </p>
        ) : (
          <p className="text-body-sm">{resumen}</p>
        )}
        <p className="text-label text-muted-foreground mt-1.5 leading-snug">
          Incluye embarques en: {ESTADOS_TEXTO}
        </p>
      </TooltipContent>
    </Tooltip>
  );
}

export const CargasActivasClienteCard = memo(function CargasActivasClienteCard({ data, isLoading, totalActivosGlobal }: Props) {
  const navigate = useNavigate();

  // Filtramos clientes cuya suma de chips visibles sea > 0 (evita filas con número grande sin chips).
  const filas = data
    .map((c) => ({ ...c, totalVisible: sumDesglose(c.desglose) }))
    .filter((c) => c.totalVisible > 0);

  function renderBody() {
    if (isLoading) {
      return <ListSkeleton rows={4} />;
    }
    if (filas.length === 0) {
      return (
        <EmptyStateInline icon={Ship} message="Sin embarques activos" className="py-6" />
      );
    }
    return filas.map((c) => (
      <FilaCliente
        key={c.clienteId}
        cliente={c}
        totalActivosGlobal={totalActivosGlobal}
        onClick={() => navigate(`/clientes/${c.clienteId}`)}
      />
    ));
  }

  return (
    <TooltipProvider>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2">
            <Ship className="h-4 w-4 text-muted-foreground" />
            Embarques activos por cliente
          </CardTitle>
          <p className="text-body-sm text-muted-foreground leading-snug">
            Suma de embarques en {ESTADOS_TEXTO}. El % de cada fila indica qué porción
            del total activo de tu organización representa ese cliente.
          </p>
        </CardHeader>
        <CardContent className="space-y-1 pt-0">{renderBody()}</CardContent>
      </Card>
    </TooltipProvider>
  );
});
