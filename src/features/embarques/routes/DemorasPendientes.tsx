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

export default function DemorasPendientes() {
  useDocumentTitle("Demoras por autorizar");
  const { isAdmin } = usePermissions();
  const [filtro, setFiltro] = useState<Filtro>("pendiente");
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
        <Select value={filtro} onValueChange={(v) => setFiltro(v as Filtro)}>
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
        <Card><CardContent className="p-4">
          {visibles.length === 0 ? vacio : <ul>{visibles.map((d) => fila(d, true))}</ul>}
        </CardContent></Card>
      </TabsContent>
      <TabsContent value="embarque" className="space-y-3">
        {grupos.length === 0 ? <Card><CardContent className="p-4">{vacio}</CardContent></Card> : grupos.map((g) => <Card key={g.embarqueId}>
          <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-2">
            <CardTitle className="text-base"><Link to={`/embarques/${g.embarqueId}`} className="text-primary hover:underline">{g.expediente}</Link></CardTitle>
            {g.cliente && !g.expediente.includes(g.cliente) && <span className="text-body-sm text-muted-foreground">{g.cliente}</span>}
            {g.pendientes > 0 && <Badge variant="warning" size="xs" className="ml-auto">{g.pendientes} pendiente(s)</Badge>}
          </CardHeader>
          <CardContent className="pt-0"><ul>{g.demoras.map((d) => fila(d, false))}</ul></CardContent>
        </Card>)}
      </TabsContent>
    </Tabs>
    {disponible && isAdmin && autorizar && <ConfirmActionDialog open onOpenChange={(open) => { if (!open) setAutorizar(null); }}
      title="Autorizar demora"
      description={<>Se habilitará para proforma y pago: <strong>{autorizar.expediente}</strong> — {autorizar.descripcion} ({formatCurrency(autorizar.monto, autorizar.moneda)}).</>}
      confirmLabel="Autorizar demora" isPending={mutation.isPending}
      onConfirm={() => mutation.mutate({ ...autorizar, decision: "autorizar" },
        { onSettled: () => setAutorizar(null) })} />}
    {disponible && isAdmin && rechazo && <RechazarDemoraDialog descripcion={rechazo.descripcion} busy={mutation.isPending}
      onClose={() => setRechazo(null)}
      onReject={(motivo) => mutation.mutate({ ...rechazo, decision: "rechazar", motivo },
        { onSettled: () => setRechazo(null) })} />}
  </PageContainer>;
}
