import { useMemo, useState } from "react";
import { Link } from "react-router";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useDocumentTitle } from "@/hooks/shared";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useDemorasBandeja } from "../hooks/useDemorasBandeja";
import { agruparPorEmbarque, avanceDemoras, type DemoraBandeja } from "../domain/demorasBandeja";
import { DemorasAvance } from "../components/demoras/DemorasAvance";
import { DemoraFila } from "../components/demoras/DemoraFila";
import { RechazarDemoraDialog } from "../components/demoras/RechazarDemoraDialog";

type Filtro = "pendiente" | "autorizada" | "rechazada" | "todos";

export default function DemorasPendientes() {
  useDocumentTitle("Demoras por autorizar");
  const { isAdmin } = usePermissions();
  const { query, mutation } = useDemorasBandeja();
  const [filtro, setFiltro] = useState<Filtro>("pendiente");
  const [rechazo, setRechazo] = useState<DemoraBandeja | null>(null);
  const todas = useMemo(() => query.data ?? [], [query.data]);
  const visibles = useMemo(() => filtro === "todos" ? todas : todas.filter((d) => d.estado === filtro), [todas, filtro]);
  const grupos = useMemo(() => agruparPorEmbarque(visibles), [visibles]);
  const fila = (d: DemoraBandeja, mostrarEmbarque: boolean) => <DemoraFila key={`${d.tipo}-${d.id}`} demora={d}
    mostrarEmbarque={mostrarEmbarque} puedeDecidir={isAdmin} busy={mutation.isPending}
    onAutorizar={(x) => mutation.mutate({ id: x.id, tipo: x.tipo, decision: "autorizar" })} onRechazar={setRechazo} />;
  const vacio = <p className="py-6 text-center text-body-sm text-muted-foreground">
    {query.isLoading ? "Cargando demoras…" : query.isError ? "No se pudieron cargar las demoras." : "No hay demoras con este filtro."}
  </p>;

  return <PageContainer width="wide" className="space-y-4">
    <PageHeader title="Demoras por autorizar" description="Revisa y decide las demoras de todos los embarques en un solo lugar." />
    <DemorasAvance avance={avanceDemoras(todas)} />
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
        {grupos.length === 0 ? <Card><CardContent>{vacio}</CardContent></Card> : grupos.map((g) => <Card key={g.embarqueId}>
          <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-2">
            <CardTitle className="text-base"><Link to={`/embarques/${g.embarqueId}`} className="text-primary hover:underline">{g.expediente}</Link></CardTitle>
            {g.cliente && !g.expediente.includes(g.cliente) && <span className="text-body-sm text-muted-foreground">{g.cliente}</span>}
            {g.pendientes > 0 && <Badge variant="warning" size="xs" className="ml-auto">{g.pendientes} pendiente(s)</Badge>}
          </CardHeader>
          <CardContent className="pt-0"><ul>{g.demoras.map((d) => fila(d, false))}</ul></CardContent>
        </Card>)}
      </TabsContent>
    </Tabs>
    {rechazo && <RechazarDemoraDialog descripcion={rechazo.descripcion} busy={mutation.isPending}
      onClose={() => setRechazo(null)}
      onReject={(motivo) => mutation.mutate({ id: rechazo.id, tipo: rechazo.tipo, decision: "rechazar", motivo },
        { onSuccess: () => setRechazo(null) })} />}
  </PageContainer>;
}
