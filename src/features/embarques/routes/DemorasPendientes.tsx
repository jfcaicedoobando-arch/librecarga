import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import PaginationControls from "@/components/shared/PaginationControls";
import { useDocumentTitle } from "@/hooks/shared";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { getErrorMessage } from "@/lib/errors";
import { formatCurrency } from "@/lib/formatters";
import { useDemorasBandeja } from "../hooks/useDemorasBandeja";
import { agruparPorEmbarque, type DemoraBandeja } from "../domain/demorasBandeja";
import { DemorasAvance } from "../components/demoras/DemorasAvance";
import { DemoraFila } from "../components/demoras/DemoraFila";
import { RechazarDemoraDialog } from "../components/demoras/RechazarDemoraDialog";

type Filtro = "pendiente" | "autorizada" | "rechazada" | "todos";
const PAGE_SIZE = 50;
const paginar = <T,>(items: T[], page: number) => {
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const actual = Math.min(page, totalPages - 1);
  return { totalPages, actual, slice: items.slice(actual * PAGE_SIZE, (actual + 1) * PAGE_SIZE) };
};
const pendienteLabel = (n: number) => `${n} ${n === 1 ? "pendiente" : "pendientes"}`;

function GrupoDemorasCard({ g, renderFila }: {
  g: ReturnType<typeof agruparPorEmbarque>[number];
  renderFila: (d: DemoraBandeja, mostrarEmbarque: boolean) => React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-2">
        <CardTitle><Link to={`/embarques/${g.embarqueId}`} className="font-mono text-primary hover:underline">{g.expediente}</Link></CardTitle>
        {g.cliente && !g.expediente.includes(g.cliente) && <span className="text-body-sm text-muted-foreground">{g.cliente}</span>}
        {g.pendientes > 0 && <Badge variant="warning" size="xs" className="ml-auto tabular-nums">{pendienteLabel(g.pendientes)}</Badge>}
      </CardHeader>
      <CardContent className="pt-0"><ul>{g.demoras.map((d) => renderFila(d, false))}</ul></CardContent>
    </Card>
  );
}

function DemorasPendientesDialogs({
  autorizar, rechazo, busy, onCloseAutorizar, onCloseRechazo, onMutate,
}: {
  autorizar: DemoraBandeja | null;
  rechazo: DemoraBandeja | null;
  busy: boolean;
  onCloseAutorizar: () => void;
  onCloseRechazo: () => void;
  onMutate: (args: DemoraBandeja & { decision: "autorizar" | "rechazar"; motivo?: string }, opts: { onSettled: () => void }) => void;
}) {
  return <>
    {autorizar && <ConfirmActionDialog open onOpenChange={(open) => { if (!open) onCloseAutorizar(); }}
      title="Autorizar demora"
      description={<>Se habilitará para proforma y pago: <strong>{autorizar.expediente}</strong> — {autorizar.descripcion} ({formatCurrency(autorizar.monto, autorizar.moneda)}).</>}
      confirmLabel="Autorizar demora" isPending={busy}
      onConfirm={() => onMutate({ ...autorizar, decision: "autorizar" }, { onSettled: onCloseAutorizar })} />}
    {rechazo && <RechazarDemoraDialog descripcion={rechazo.descripcion} busy={busy}
      onClose={onCloseRechazo}
      onReject={(motivo) => onMutate({ ...rechazo, decision: "rechazar", motivo }, { onSettled: onCloseRechazo })} />}
  </>;
}

export default function DemorasPendientes() {
  useDocumentTitle("Demoras por autorizar");
  const { isAdmin } = usePermissions();
  const [filtro, setFiltro] = useState<Filtro>("pendiente");
  const [pageLista, setPageLista] = useState(0);
  const [pageGrupos, setPageGrupos] = useState(0);
  const { query, resumen, mutation } = useDemorasBandeja(filtro);
  const error = query.isError ? query.error : resumen.error;
  const disponible = query.isSuccess && resumen.isSuccess;
  const [autorizar, setAutorizar] = useState<DemoraBandeja | null>(null);
  const [rechazo, setRechazo] = useState<DemoraBandeja | null>(null);
  useEffect(() => {
    if (!disponible || !isAdmin) { setAutorizar(null); setRechazo(null); }
  }, [disponible, isAdmin]);
  const visibles = useMemo(() => query.data ?? [], [query.data]);
  const grupos = useMemo(() => agruparPorEmbarque(visibles), [visibles]);
  const listaPag = useMemo(() => paginar(visibles, pageLista), [visibles, pageLista]);
  const gruposPag = useMemo(() => paginar(grupos, pageGrupos), [grupos, pageGrupos]);
  const fila = (d: DemoraBandeja, mostrarEmbarque: boolean) => <DemoraFila key={`${d.tipo}-${d.id}`} demora={d}
    mostrarEmbarque={mostrarEmbarque} puedeDecidir={isAdmin && disponible} busy={mutation.isPending}
    onAutorizar={setAutorizar} onRechazar={setRechazo} />;
  const vacio = query.isLoading
    ? <ListSkeleton rows={4} />
    : error ? null : <EmptyStateInline message="No hay demoras con este filtro." />;

  return <PageContainer width="wide" className="space-y-4">
    <PageHeader title="Demoras por autorizar" description="Revisa y decide las demoras de todos los embarques en un solo lugar."
      actions={<Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-9">
        <Link to="/embarques"><ArrowLeft className="mr-2 size-4" /> Volver a embarques</Link>
      </Button>} />
    {error && <ErrorStateInline title="No se pudieron cargar las demoras" message={getErrorMessage(error)}
      onRetry={() => { void query.refetch(); void resumen.refetch(); }} retrying={query.isFetching || resumen.isFetching} />}
    {disponible && <DemorasAvance avance={resumen.data} />}
    <Tabs defaultValue="lista">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList>
          <TabsTrigger value="lista">Lista</TabsTrigger>
          <TabsTrigger value="embarque">Por embarque</TabsTrigger>
        </TabsList>
        <Select value={filtro} onValueChange={(v) => { setFiltro(v as Filtro); setPageLista(0); setPageGrupos(0); }}>
          <SelectTrigger className="w-48" aria-label="Estado de la demora"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="pendiente">Pendientes</SelectItem>
            <SelectItem value="autorizada">Autorizadas</SelectItem>
            <SelectItem value="rechazada">Rechazadas</SelectItem>
            <SelectItem value="todos">Todas</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <TabsContent value="lista">
        <Card><CardContent className="p-0">
          {visibles.length === 0 ? <div className="p-4">{vacio}</div> : <ul className="px-4">{listaPag.slice.map((d) => fila(d, true))}</ul>}
          <PaginationControls page={listaPag.actual} totalPages={listaPag.totalPages} pageSize={PAGE_SIZE} total={visibles.length} onPageChange={setPageLista} hideWhenSinglePage />
        </CardContent></Card>
      </TabsContent>
      <TabsContent value="embarque" className="space-y-3">
        {grupos.length === 0 ? <Card><CardContent className="p-4">{vacio}</CardContent></Card> : gruposPag.slice.map((g) => (
          <GrupoDemorasCard key={g.embarqueId} g={g} renderFila={fila} />
        ))}
        {grupos.length > 0 && <PaginationControls page={gruposPag.actual} totalPages={gruposPag.totalPages} pageSize={PAGE_SIZE} total={grupos.length} onPageChange={setPageGrupos} hideWhenSinglePage />}
      </TabsContent>
    </Tabs>
    {disponible && isAdmin && <DemorasPendientesDialogs autorizar={autorizar} rechazo={rechazo} busy={mutation.isPending}
      onCloseAutorizar={() => setAutorizar(null)} onCloseRechazo={() => setRechazo(null)} onMutate={mutation.mutate} />}
  </PageContainer>;
}
