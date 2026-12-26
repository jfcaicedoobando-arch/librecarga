/**
 * Listado de tarifas del agente. Permite crear, editar (sólo borradores/rechazadas)
 * y duplicar (cualquier estado). La aprobación a 'vigente' la hace operaciones.
 * v13.172.17: migrado de `<Table>` crudo a `DataTable` (Fase 4 homologación).
 * v13.182.0: columnas + `EstadoBadge` extraídos a `_sections/agenteTarifasColumns.tsx`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PortalPageShell } from "@/components/layout/portal/PortalPageShell";
import { DetailTabLabel } from "@/components/shared/DetailTabLabel";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { useAgenteTarifas } from "@/features/portal-agente/hooks";
import { AgenteTarifaForm } from "@/features/portal-agente/components/AgenteTarifaForm";
import { AgenteTarifaMultimodoForm } from "@/features/portal-agente/components/AgenteTarifaMultimodoForm";
import { Plus, Plane, FileSpreadsheet, Info } from "lucide-react";
import type { TarifaInput, TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import type { TarifaMultimodoForm } from "@/features/costeo/domain/tarifaMultimodo";
import { fetchRecargosDeTarifa } from "@/features/costeo/services/topTarifas";
import type { AgenteTarifaRow } from "@/features/portal-agente/services";
import { buildAgenteTarifasColumns, toInitial } from "./_sections/agenteTarifasColumns";
import { recargosInicialesAgente, toMultimodoInitial } from "./_sections/agenteTarifaRutaLabel";
import { AgenteTarifaCard } from "./_sections/AgenteTarifaCard";
import { todayLocalISO } from "@/lib/date/today";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { FILTROS_TARIFAS_AGENTE, filtroDeTarifaAgente, type FiltroTarifasAgente } from "./_sections/agenteTarifasFiltros";
import { notifyError } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import { useDocumentTitle } from "@/hooks/shared";

interface EditorState {
  open: boolean;
  modo: "crear" | "editar" | "duplicar";
  tarifaId?: string;
  initial?: Partial<TarifaInput>;
}

export default function AgenteTarifas() {
  useDocumentTitle("Mis Tarifas");
  const { data: tarifas = [], isLoading, isError, refetch } = useAgenteTarifas();
  const [searchParams, setSearchParams] = useSearchParams();
  const estado = searchParams.get("estado");
  const filtro = estado === "rechazadas" ? "rechazada" : FILTROS_TARIFAS_AGENTE.find(({ value }) => value === estado)?.value ?? "todas";
  const setFiltro = (value: FiltroTarifasAgente) => {
    setSearchParams((prev) => {
      const siguiente = new URLSearchParams(prev);
      if (value === "todas") siguiente.delete("estado");
      else siguiente.set("estado", value === "rechazada" ? "rechazadas" : value);
      return siguiente;
    }, { replace: true });
  };
  const [editor, setEditor] = useState<EditorState>({ open: false, modo: "crear" });
  const [multimodo, setMultimodo] = useState<{ open: boolean; modo: "crear" | "duplicar"; inicial?: Partial<TarifaMultimodoForm>; recargos?: TarifaRecargoInput[] }>({ open: false, modo: "crear" });
  const [tarifaEnCarga, setTarifaEnCarga] = useState<string | null>(null);
  const solicitud = useRef(0);
  useEffect(() => () => { solicitud.current += 1; }, []);

  const hoy = todayLocalISO();
  const clasificadas = useMemo(
    () => tarifas.map((tarifa) => ({ tarifa, filtro: filtroDeTarifaAgente(tarifa, hoy) })),
    [tarifas, hoy],
  );

  const filtradas = useMemo(() => {
    if (filtro === "todas") return tarifas;
    return clasificadas.filter((t) => t.filtro === filtro).map((t) => t.tarifa);
  }, [tarifas, filtro, clasificadas]);

  const abrirTarifa = useCallback(async function cargarTarifa(t: AgenteTarifaRow, modo: "editar" | "duplicar") {
    const pedido = ++solicitud.current;
    setTarifaEnCarga(t.id);
    const editar = modo === "editar";
    try {
      const rows = await fetchRecargosDeTarifa(t.id);
      if (solicitud.current !== pedido) return;
      const recargos = recargosInicialesAgente(rows, editar);
      if (t.modo === "Aéreo" || t.modo === "Terrestre") {
        setMultimodo({ open: true, modo: "duplicar", inicial: toMultimodoInitial(t), recargos });
        return;
      }
      setEditor({ open: true, modo, tarifaId: editar ? t.id : undefined, initial: toInitial(t, recargos) });
    } catch (error: unknown) {
      if (solicitud.current !== pedido) return;
      notifyError(undefined, editar ? {
        title: "No se pudo abrir la tarifa para editar",
        description: getErrorMessage(error), error, method: "AGENTE_EDITAR_TARIFA",
      } : {
        title: "No se pudieron cargar los recargos de la tarifa",
        description: "Reintenta para duplicar la tarifa con sus recargos.",
        error, method: "AGENTE_DUPLICAR_TARIFA", context: { tarifaId: t.id },
        action: { label: "Reintentar", onClick: () => { void cargarTarifa(t, modo); } },
      });
    } finally {
      if (solicitud.current === pedido) setTarifaEnCarga(null);
    }
  }, []);

  const nuevaTarifa = (multimodal: boolean) => {
    solicitud.current += 1;
    setTarifaEnCarga(null);
    if (multimodal) setMultimodo({ open: true, modo: "crear" });
    else setEditor({ open: true, modo: "crear" });
  };

  const columns = useMemo(
    () => buildAgenteTarifasColumns({
      onEditar: (t) => { void abrirTarifa(t, "editar"); },
      onDuplicar: (t) => { void abrirTarifa(t, "duplicar"); },
      tarifaEnCarga,
    }),
    [abrirTarifa, tarifaEnCarga],
  );

  return (
    <PortalPageShell
      icon={<FileSpreadsheet className="h-6 w-6 text-accent" />}
      title="Mis tarifas"
      description="Tarifas marítimas, aéreas y terrestres que has subido. Quedan en borrador hasta que operaciones las aprueba."
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => nuevaTarifa(true)}>
            <Plane className="size-4 mr-1" /> Aérea / Terrestre
          </Button>
          <Button onClick={() => nuevaTarifa(false)}>
            <Plus className="size-4 mr-1" /> Nueva tarifa
          </Button>
        </div>
      }
    >

      <Alert variant="info">
        <Info className="size-4" aria-hidden="true" />
        <AlertDescription className="text-body-sm">
          <strong>¿Cómo funciona?</strong> Captura o actualiza una tarifa y queda en <em>borrador</em>.
          Operaciones la revisa y la pasa a <em>vigente</em> — entonces aparece como opción en las
          cotizaciones que envían los vendedores. Si la <em>rechazan</em>, edítala y vuelve a guardarla.
          Las tarifas <em>vigentes</em> no se pueden editar: usa <strong>Duplicar</strong> para crear una versión nueva.
        </AlertDescription>
      </Alert>

      <Tabs value={filtro} onValueChange={(v) => setFiltro(v as FiltroTarifasAgente)}>
        <TabsList variant="seccion" className="h-auto flex flex-wrap justify-start gap-1">
          {FILTROS_TARIFAS_AGENTE.map(({ value, label }) => (
            <TabsTrigger variant="seccion" key={value} value={value}>
              <DetailTabLabel count={value === "todas" ? tarifas.length : clasificadas.filter((t) => t.filtro === value).length}>{label}</DetailTabLabel>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
      <ResponsiveDataTable<AgenteTarifaRow>
        columns={columns}
        data={filtradas}
        rowKey={(t) => t.id}
        isLoading={isLoading}
        emptyState={tarifas.length === 0
          ? <EmptyStateInline message="Aún no has registrado tarifas."
              action={{ label: "Nueva tarifa", onClick: () => nuevaTarifa(false) }} />
          : <EmptyStateInline message="No hay tarifas en este estado."
              action={{ label: "Ver todas las tarifas", onClick: () => setFiltro("todas") }} />}
        mobileCard={(t) => (
          <AgenteTarifaCard
            t={t}
            onEditar={(x) => { void abrirTarifa(x, "editar"); }}
            onDuplicar={(x) => { void abrirTarifa(x, "duplicar"); }}
            tarifaEnCarga={tarifaEnCarga}
          />
        )}
      />
      )}


      <AgenteTarifaForm
        open={editor.open}
        onOpenChange={(o) => setEditor((s) => ({ ...s, open: o }))}
        modo={editor.modo}
        tarifaId={editor.tarifaId}
        initial={editor.initial}
      />
      {multimodo.open && (
        <AgenteTarifaMultimodoForm
          open={multimodo.open}
          onOpenChange={(o) => setMultimodo((s) => ({ ...s, open: o }))}
          modo={multimodo.modo}
          inicial={multimodo.inicial}
          recargosIniciales={multimodo.recargos}
        />
      )}
    </PortalPageShell>
  );
}
