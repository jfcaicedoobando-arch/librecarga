import { Link } from "react-router";
import { Warehouse } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PortalPageShell } from "@/features/portal";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { DetailSkeleton } from "@/components/shared/skeletons";
import { formatDate } from "@/lib/formatters";
import { useDocumentTitle } from "@/hooks/shared";
import { usePortalAlmacenajes } from "../hooks/usePortalAlmacenaje";

export default function PortalAlmacenajes() {
  useDocumentTitle("Mi almacenaje");
  const { data, isLoading, isError, refetch } = usePortalAlmacenajes();
  if (isLoading) return <DetailSkeleton />;
  return <PortalPageShell>
    <div><h1 className="text-h2 flex items-center gap-2"><Warehouse className="size-6 text-accent" />Mi almacenaje</h1>
      <p className="text-body-sm text-muted-foreground">Consulta tus estadías y solicita la salida de tu mercancía.</p></div>
    {isError ? <ErrorStateInline title="No pudimos cargar tu almacenaje" message="Reintenta para consultar tus servicios." onRetry={() => void refetch()} /> : data?.length === 0 ? (
      <EmptyStateInline icon={Warehouse} message="Sin servicios de almacenaje" hint="Cuando contrates almacenaje, aquí verás el ingreso y la salida de tu mercancía." />
    ) : <div className="grid gap-4 md:grid-cols-2">{data?.map((s) => <Card key={s.id}>
      <CardHeader className="flex flex-row items-start justify-between gap-2"><div>
        <CardTitle>{s.expediente}</CardTitle><p className="text-body-sm text-muted-foreground">{s.almacen ?? "Almacén proveedor"}</p></div>
        <Badge variant={s.fecha_salida_real ? "success" : "outline"}>{s.estado}</Badge></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-body-sm">{s.descripcion_mercancia ?? "Mercancía almacenada"}</p>
        <div className="grid grid-cols-2 gap-2 text-body-sm"><span>Ingreso: <strong>{s.fecha_ingreso_real ? formatDate(s.fecha_ingreso_real) : "Pendiente"}</strong></span>
          <span>Salida: <strong>{s.fecha_salida_real ? formatDate(s.fecha_salida_real) : "Pendiente"}</strong></span></div>
        <Button asChild variant="outline" className="w-full"><Link to={`/portal/almacenaje/${s.id}`}>Ver detalle y solicitar salida</Link></Button>
      </CardContent>
    </Card>)}</div>}
  </PortalPageShell>;
}
