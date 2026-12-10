/**
 * Bandeja de Pricing: solicitudes enviadas desde el CRM, ordenadas por
 * vencimiento. Vive como pestaña dentro de `/costeo/tarifas?tab=bandeja`.
 * El estado «Cotizada»/«Finalizada» es derivado de cotizaciones vigentes.
 */
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/PageHeader";
import PaginationControls from "@/components/shared/PaginationControls";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBandejaPricing } from "@/features/crm/hooks/usePricingCrm";
import { PAGINA_PRICING } from "@/features/crm/services/pricing/pricingCrm";
import { DESCRIPCION_PLAZOS_MODO } from "@/features/crm/services/pricing/modoPricing";
import { esGerenteOps } from "@/features/crm/services/pricing/plazoPricing";
import { useAuth } from "@/lib/contexts/AuthContext";
import { ModosEjecutivoPanel } from "@/features/crm/components/pricing/ModosEjecutivoPanel";
import { TabsModoPricing } from "@/features/crm/components/pricing/TabsModoPricing";
import { useModoPropioPricing } from "@/features/crm/hooks/useFlujoPricing";
import { DetalleDeSolicitud, FilaSolicitudPricing } from "./BandejaPricingPanel.parts";
import { NuevaSolicitudDesdeBandejaButton } from "./NuevaSolicitudDesdeBandejaButton";

const ESTADOS = [
  { value: "abiertas", label: "Por responder" },
  { value: "borrador", label: "Mis borradores" },
  { value: "info_requerida", label: "Información requerida" },
  { value: "respondida", label: "Respondidas por cotizar" },
  { value: "cotizada", label: "Finalizadas" },
  { value: "sin_opcion", label: "Sin opción" },
  { value: "cancelada", label: "Canceladas" },
  { value: "todos", label: "Todas" },
];

const MENSAJES_VACIOS: Record<string, string> = {
  abiertas: "No hay solicitudes por responder.",
  borrador: "No tienes solicitudes en borrador.",
  info_requerida: "No hay solicitudes esperando información.",
  sin_opcion: "No hay solicitudes cerradas sin opción.",
  respondida: "No hay solicitudes respondidas pendientes de cotizar.",
  cotizada: "No hay solicitudes finalizadas.",
  cancelada: "No hay solicitudes canceladas.",
  todos: "Aún no hay solicitudes de Pricing.",
};

function paginaDesdeUrl(valor: string | null) {
  if (valor === null) return 0;
  const numero = Number(valor);
  return /^\d+$/.test(valor) && Number.isSafeInteger(numero)
    && numero < Math.floor(Number.MAX_SAFE_INTEGER / PAGINA_PRICING) ? numero : null;
}

function ResultadosBandeja({ consulta, id, total, paginas, pagina, corrigiendoPagina, onDetalle, onPagina, estado, onVerTodas }: {
  consulta: ReturnType<typeof useBandejaPricing>;
  id: string | null;
  total: number;
  paginas: number;
  pagina: number;
  corrigiendoPagina: boolean;
  onDetalle: (id: string | null) => void;
  onPagina: (pagina: number) => void;
  estado: string;
  onVerTodas: () => void;
}) {
  if (consulta.error) {
    return <ErrorStateInline message="No se pudieron cargar las solicitudes." onRetry={() => void consulta.refetch()} />;
  }
  if (consulta.isPlaceholderData) {
    return <div role="status"><EmptyStateInline loading message="Actualizando solicitudes…" /></div>;
  }
  if (consulta.isLoading || corrigiendoPagina) return <EmptyStateInline loading message="Cargando solicitudes…" />;
  if (total === 0) {
    return (
      <EmptyStateInline
        message={MENSAJES_VACIOS[estado] ?? "No hay solicitudes con este estado."}
        action={estado !== "todos" ? { label: "Ver todas las solicitudes", onClick: onVerTodas } : undefined}
      />
    );
  }

  return (
    <>
      <div className="space-y-2">
        {consulta.data?.filas.map((solicitud) => (
          <FilaSolicitudPricing
            key={solicitud.id}
            solicitud={solicitud}
            activa={id === solicitud.id}
            onClick={() => onDetalle(id === solicitud.id ? null : solicitud.id)}
          />
        ))}
      </div>
      <PaginationControls page={pagina} totalPages={paginas} total={total} pageSize={PAGINA_PRICING} onPageChange={onPagina} />
    </>
  );
}

export function BandejaPricingPanel() {
  const [params, setParams] = useSearchParams();
  const resultados = useRef<HTMLElement>(null);
  const tituloResultados = useRef<HTMLHeadingElement>(null);
  const { effectiveRole } = useAuth();
  const estado = params.get("estado") ?? "abiertas";
  const modoPropio = useModoPropioPricing();
  const modo = params.get("modo") ?? modoPropio;
  const indice = paginaDesdeUrl(params.get("p"));
  const pagina = indice ?? 0;
  const id = params.get("id");
  const consulta = useBandejaPricing(estado, pagina, modo);
  const { data, isPlaceholderData, error } = consulta;

  const cambiar = (k: string, v: string | null) => {
    const n = new URLSearchParams(params);
    if (v == null) n.delete(k); else n.set(k, v);
    if (k === "estado" || k === "modo") n.delete("p");
    setParams(n, { replace: true });
  };

  const puedeConfigurar = esGerenteOps(effectiveRole);
  const total = data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / PAGINA_PRICING));
  const paginaDisponible = data && !isPlaceholderData && !error ? Math.min(pagina, paginas - 1) : pagina;

  useEffect(() => {
    if (indice !== null && pagina === paginaDisponible) return;
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (paginaDisponible === 0) next.delete("p");
      else next.set("p", String(paginaDisponible));
      return next;
    }, { replace: true });
  }, [indice, pagina, paginaDisponible, setParams]);

  return (
    <>
      <PageHeader
        title="Bandeja de pricing"
        description={DESCRIPCION_PLAZOS_MODO}
        actions={<NuevaSolicitudDesdeBandejaButton onRevisarTarifario={(solicitudId) => cambiar("id", solicitudId)} />}
      />
      {puedeConfigurar && <ModosEjecutivoPanel />}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <TabsModoPricing valor={modo} onCambiar={(v) => cambiar("modo", v)} />
        <div className="flex items-center gap-2">
          <Select value={estado} onValueChange={(v) => cambiar("estado", v)}>
            <SelectTrigger className="w-full sm:w-52" aria-label="Estado de la solicitud">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ESTADOS.map((e) => <SelectItem key={e.value} value={e.value}>{e.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {data && (
            <Badge variant="neutral" size="sm" className="shrink-0 tabular-nums">
              {total}
            </Badge>
          )}
        </div>
      </div>

      {id && (
        <DetalleDeSolicitud
          id={id}
          onClose={() => {
            const fila = resultados.current?.querySelector<HTMLButtonElement>('button[aria-controls="detalle-solicitud-pricing"]');
            (fila ?? tituloResultados.current)?.focus();
            cambiar("id", null);
          }}
        />
      )}

      <section ref={resultados} aria-labelledby="resultados-bandeja-pricing">
        <h2 ref={tituloResultados} id="resultados-bandeja-pricing" className="sr-only focus:not-sr-only" tabIndex={-1}>
          Solicitudes de Pricing
        </h2>
        <ResultadosBandeja
          consulta={consulta}
          id={id}
          total={total}
          paginas={paginas}
          pagina={paginaDisponible}
          estado={estado}
          onVerTodas={() => cambiar("estado", "todos")}
          corrigiendoPagina={pagina !== paginaDisponible}
          onDetalle={(solicitudId) => cambiar("id", solicitudId)}
          onPagina={(p) => cambiar("p", String(p))}
        />
      </section>
    </>
  );
}
