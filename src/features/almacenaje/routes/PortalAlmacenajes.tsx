import { useState } from "react";
import { Link } from "react-router";
import { Warehouse } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PortalPageShell } from "@/components/layout/portal/PortalPageShell";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { DetailSkeleton } from "@/components/shared/skeletons";
import PaginationControls from "@/components/shared/PaginationControls";
import { formatDate } from "@/lib/formatters";
import { useDocumentTitle } from "@/hooks/shared";
import { usePortalAlmacenajes } from "../hooks/usePortalAlmacenaje";

const PAGE_SIZE = 50;

export default function PortalAlmacenajes() {
  useDocumentTitle("Mi almacenaje");
  const { data, isLoading, isError, refetch } = usePortalAlmacenajes();
  const [page, setPage] = useState(0);
  if (isLoading) return <PortalPageShell><DetailSkeleton /></PortalPageShell>;
  const rows = data ?? [];
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pagina = Math.min(page, totalPages - 1);
  const visibles = rows.slice(pagina * PAGE_SIZE, (pagina + 1) * PAGE_SIZE);
  return <PortalPageShell title="Mi almacenaje" icon={<Warehouse className="size-6 text-accent" />}
    description="Consulta tus estadías y solicita la salida de tu mercancía.">
    {isError ? <ErrorStateInline title="No pudimos cargar tu almacenaje" message="Reintenta para consultar tus servicios." onRetry={() => void refetch()} /> : rows.length === 0 ? (
      <EmptyStateInline icon={Warehouse} message="Sin servicios de almacenaje" hint="Cuando contrates almacenaje, aquí verás el ingreso y la salida de tu mercancía." />
    ) : <div className="space-y-4"><div className="grid gap-4 md:grid-cols-2">{visibles.map((s) => <Card key={s.id}>
      <CardHeader className="flex flex-row items-start justify-between gap-2"><div>
        <CardTitle className="font-mono tracking-normal">{s.expediente}</CardTitle><p className="text-body-sm text-muted-foreground">{s.almacen ?? "Almacén proveedor"}</p></div>
        <Badge variant={s.fecha_salida_real ? "success" : "outline"}>{s.estado}</Badge></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-body-sm">{s.descripcion_mercancia ?? "Mercancía almacenada"}</p>
        <div className="grid grid-cols-2 gap-2 text-body-sm"><span>Ingreso: <strong className="tabular-nums">{s.fecha_ingreso_real ? formatDate(s.fecha_ingreso_real) : "Pendiente"}</strong></span>
          <span>Salida: <strong className="tabular-nums">{s.fecha_salida_real ? formatDate(s.fecha_salida_real) : "Pendiente"}</strong></span></div>
        <Button asChild variant="outline" className="w-full"><Link to={`/portal/almacenaje/${s.id}`}>Ver detalle y solicitar salida</Link></Button>
      </CardContent>
    </Card>)}</div><PaginationControls page={pagina} totalPages={totalPages} pageSize={PAGE_SIZE} total={rows.length} onPageChange={setPage} hideWhenSinglePage /></div>}
  </PortalPageShell>;
}
