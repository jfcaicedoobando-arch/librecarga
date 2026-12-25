/**
 * Embarques donde el agente autenticado figura como agente de carga.
 * Sólo lectura, sin datos comerciales (RLS lo restringe a esta vista mínima).
 * v13.172.17: migrado a `DataTable` (Fase 4 homologación).
 */
import { useMemo, useRef, useState } from "react";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { PortalPageShell } from "@/components/layout/portal/PortalPageShell";
import PaginationControls from "@/components/shared/PaginationControls";
import SearchInput from "@/components/shared/SearchInput";
import { Button } from "@/components/ui/button";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { statusColumn } from "@/components/shared/dataTable/columnBuilders";
import { sortByString, sortByDate } from "@/components/shared/dataTable/sortingFns";
import { Ship } from "lucide-react";
import { useAgenteEmbarques } from "@/features/portal-agente/hooks";
import { useDocumentTitle } from "@/hooks/shared";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { etiquetaRutaTexto } from "@/features/costeo";
import { getOrigen, getDestino } from "@/lib/formatters/places";
import { formatFechaDia } from "@/lib/formatters/dates";
import { etiquetaExpedienteAgente } from "./_sections/agenteEmbarqueLabels";
import { calcularEstadoEmbarque } from "@/features/embarques/domain/embarque";

type EmbarqueAgente = ReturnType<typeof useAgenteEmbarques>["data"] extends readonly (infer U)[] | undefined ? U : never;

function rutaVisible(e: EmbarqueAgente): string {
  return etiquetaRutaTexto(getOrigen(e), getDestino(e));
}

function estadoVisible(e: EmbarqueAgente): string {
  return calcularEstadoEmbarque(e.modo, e.tipo, e.etd, e.eta, e.estado, e.fecha_llegada_real);
}

function requiereHistorial(termino: string) {
  // El folio de borrador se construye en el navegador. PostgREST, además,
  // interpreta el asterisco como comodín y limita la longitud de la URL.
  return !!termino && ("borrador".includes(termino) || /^(?:[a-z]* )?[a-f0-9]{1,8}$/.test(termino)
    || termino.includes("*") || termino.length > 120);
}

function useListadoAgente() {
  const [pagina, setPagina] = useState(0);
  const [historial, setHistorial] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const buscador = useRef<HTMLInputElement>(null);
  const texto = busqueda.trim().toLocaleLowerCase("es-MX");
  const termino = useDebouncedValue(texto);
  const completo = historial || requiereHistorial(termino);
  const consulta = useAgenteEmbarques(completo ? undefined : pagina, completo ? "" : termino);
  const { data: embarques = [], isError, refetch, hayMas } = consulta;
  const isLoading = consulta.isLoading || texto !== termino;
  const cambiarBusqueda = (valor: string) => { setPagina(0); setBusqueda(valor); };
  const encontrados = useMemo(() => !termino ? embarques : embarques.filter((e) =>
    [etiquetaExpedienteAgente(e.expediente, e.id), e.bl_master].some(
      (dato) => dato?.toLocaleLowerCase("es-MX").includes(termino),
    ),
  ), [embarques, termino]);

  const mostrarBusqueda = Boolean(busqueda || termino || embarques.length || pagina || historial);
  return { pagina, setPagina, historial, setHistorial, busqueda, buscador, cambiarBusqueda, termino,
    completo, embarques, isError, refetch, hayMas, isLoading, encontrados, mostrarBusqueda };
}

export default function AgenteEmbarques() {
  useDocumentTitle("Mis Embarques");
  const { pagina, setPagina, historial, setHistorial, busqueda, buscador, cambiarBusqueda, termino,
    completo, embarques, isError, refetch, hayMas, isLoading, encontrados, mostrarBusqueda } = useListadoAgente();

  const columns = useMemo<ColumnDef<EmbarqueAgente, unknown>[]>(
    () => defineColumns<EmbarqueAgente>([
      {
        id: "expediente",
        header: "Expediente",
        accessorFn: (e) => etiquetaExpedienteAgente(e.expediente, e.id),
        sortFn: sortByString((e) => etiquetaExpedienteAgente(e.expediente, e.id)),
        enableSorting: true,
        meta: { sticky: true, className: "font-medium" },
        cell: ({ row }) => etiquetaExpedienteAgente(row.original.expediente, row.original.id),
      },
      {
        id: "modo",
        header: "Modo",
        accessorFn: (e) => e.modo,
        enableSorting: true,
        meta: { className: "text-label" },
        cell: ({ row }) => row.original.modo,
      },
      {
        id: "ruta",
        header: "Ruta",
        accessorFn: rutaVisible,
        meta: { className: "text-label" },
        cell: ({ row }) => rutaVisible(row.original),
      },
      {
        id: "bl_master",
        header: "BL Master",
        accessorFn: (e) => e.bl_master ?? "",
        meta: { className: "text-label font-mono" },
        cell: ({ row }) => row.original.bl_master ?? "—",
      },
      {
        id: "etd",
        header: "ETD",
        accessorFn: (e) => e.etd,
        sortFn: sortByDate((e) => e.etd),
        enableSorting: true,
        meta: { className: "text-label" },
        cell: ({ row }) => formatFechaDia(row.original.etd),
      },
      {
        id: "eta",
        header: "ETA",
        accessorFn: (e) => e.eta,
        sortFn: sortByDate((e) => e.eta),
        enableSorting: true,
        meta: { className: "text-label" },
        cell: ({ row }) => formatFechaDia(row.original.eta),
      },
      statusColumn<EmbarqueAgente>({
        domain: "embarque",
        accessor: estadoVisible,
      }),
    ]),
    [],
  );

  return (
    <PortalPageShell
      icon={<Ship className="h-6 w-6 text-accent" />}
      title="Mis embarques"
      description="Embarques donde figuras como agente de carga. Sólo lectura — sin datos comerciales del cliente final."
    >

      {mostrarBusqueda && (
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput ref={buscador} value={busqueda} onChange={cambiarBusqueda}
            placeholder="Buscar por expediente o BL Master…" className="min-w-0 flex-1 sm:max-w-sm" />
          {busqueda && (
            <Button type="button" variant="outline" size="sm" onClick={() => { cambiarBusqueda(""); buscador.current?.focus(); }}>
              Limpiar búsqueda
            </Button>
          )}
          {termino && !isLoading && <span role="status" className="text-body-sm text-muted-foreground">
            {encontrados.length} {completo ? `de ${embarques.length} embarques` : "resultados en esta página"}
          </span>}
          {historial && <Button variant="ghost" size="sm" onClick={() => setHistorial(false)}>Volver a páginas</Button>}
        </div>
      )}

      {!completo && (hayMas || pagina > 0) && (
        <div className="space-y-2 rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
            <span role="status" className="text-body-sm text-muted-foreground">Página {pagina + 1} · Orden por página</span>
            <Button variant="ghost" size="sm" onClick={() => setHistorial(true)}>Ver historial completo</Button>
          </div>
          <PaginationControls page={pagina} totalPages={hayMas ? pagina + 2 : pagina + 1} onPageChange={setPagina} />
        </div>
      )}

      {isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
      <ResponsiveDataTable<EmbarqueAgente>
        columns={columns}
        data={encontrados}
        rowKey={(e) => e.id}
        isLoading={isLoading}
        emptyMessage={termino
          ? "Sin coincidencias por expediente o BL Master."
          : "Aún no hay embarques asignados a tu agente. Operaciones asigna embarques al agente cuando la cotización u operación lo vincula."}
        mobileCard={(e) => (
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium break-words">{etiquetaExpedienteAgente(e.expediente, e.id)}</span>
              <StatusBadge domain="embarque" status={estadoVisible(e)} />
            </div>
            <p className="text-body-sm break-words">{rutaVisible(e)}</p>
            <p className="text-label text-muted-foreground tabular-nums">
              {e.modo} · ETD {formatFechaDia(e.etd)} · ETA {formatFechaDia(e.eta)}
            </p>
            {e.bl_master && <p className="text-label text-muted-foreground break-all">BL Master: {e.bl_master}</p>}
          </div>
        )}
      />
      )}

    </PortalPageShell>
  );
}
