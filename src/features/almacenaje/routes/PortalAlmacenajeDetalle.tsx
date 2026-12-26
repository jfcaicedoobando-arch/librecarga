import { useState } from "react";
import { useParams } from "react-router";
import { Warehouse } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PortalPageShell } from "@/components/layout/portal/PortalPageShell";
import { DetailHeader } from "@/components/shared/DetailHeader";
import { DetailSkeleton } from "@/components/shared/skeletons";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { hoyMx } from "@/lib/date/mx";
import { useDocumentTitle } from "@/hooks/shared";
import { usePortalAlmacenajes, useSolicitarSalidaAlmacenaje } from "../hooks/usePortalAlmacenaje";
import type { PortalAlmacenaje } from "../services/portal";

function UltimaSalida({ servicio }: { servicio: PortalAlmacenaje }) {
  const salida = servicio.salida;
  return <Card><CardHeader><CardTitle>Última solicitud de salida</CardTitle></CardHeader><CardContent>
    {!salida ? <EmptyStateInline message="Aún no solicitas una salida." /> : <div className="space-y-2">
      <Badge variant={salida.estado === "confirmada" ? "success" : salida.estado === "rechazada" ? "destructive" : "outline"}>{salida.estado}</Badge>
      <p>Fecha solicitada: <strong>{formatDate(salida.fecha_solicitada)}</strong></p>
      {salida.motivo_rechazo && <p className="text-body-sm text-destructive">Motivo: {salida.motivo_rechazo}</p>}
    </div>}
  </CardContent></Card>;
}

function SolicitarSalida({ servicio }: { servicio: PortalAlmacenaje }) {
  const solicitud = useSolicitarSalidaAlmacenaje(servicio.id);
  const [fecha, setFecha] = useState(hoyMx());
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [comentario, setComentario] = useState("");
  const pendiente = servicio.salida?.estado === "solicitada";
  const texto = !servicio.fecha_ingreso_real ? "Disponible al confirmar el ingreso" : pendiente ? "Salida ya solicitada" : "Enviar solicitud de salida";
  const bloqueado = pendiente || !servicio.fecha_ingreso_real || solicitud.isPending;
  return <Card><CardHeader><CardTitle>Solicitar salida</CardTitle></CardHeader><CardContent className="space-y-3">
    <div className="grid gap-1.5"><Label htmlFor="fecha-salida-portal">Fecha deseada</Label>
      <DatePickerMx id="fecha-salida-portal" min={hoyMx()} value={fecha} allowClear={false} disabled={bloqueado} onInvalidChange={setFechaInvalida} onChange={(v) => setFecha(v)} /></div>
    <div className="grid gap-1.5"><Label htmlFor="comentario-salida-portal">Comentario para operaciones</Label>
      <Textarea id="comentario-salida-portal" maxLength={500} value={comentario} disabled={bloqueado} onChange={(e) => setComentario(e.target.value)} /></div>
    <Button loading={solicitud.isPending} disabled={!fecha || fechaInvalida || bloqueado}
      onClick={() => solicitud.mutate({ fecha, comentario: comentario.trim() })}>{texto}</Button>
  </CardContent></Card>;
}

function Contenido({ servicio }: { servicio: PortalAlmacenaje }) {
  return <PortalPageShell>
    <DetailHeader backTo="/portal/almacenaje" backLabel="Volver a Mi almacenaje"
      icon={<Warehouse className="size-6 text-accent" />} title={servicio.expediente}
      subtitle={servicio.almacen ?? "Almacén proveedor"} badge={<Badge variant={servicio.fecha_salida_real ? "success" : "outline"}>{servicio.estado}</Badge>} />
    <div className="grid gap-4 md:grid-cols-2">
      <Card><CardHeader><CardTitle>Estadía</CardTitle></CardHeader><CardContent className="space-y-2 text-body">
        <p>{servicio.descripcion_mercancia ?? "Mercancía almacenada"}</p>
        <p>Ingreso: <strong>{servicio.fecha_ingreso_real ? formatDate(servicio.fecha_ingreso_real) : "Pendiente"}</strong></p>
        <p>Salida: <strong>{servicio.fecha_salida_real ? formatDate(servicio.fecha_salida_real) : "Pendiente"}</strong></p>
        {servicio.dias_estadia != null && <p className="tabular-nums">Días transcurridos: <strong>{servicio.dias_estadia}</strong></p>}
      </CardContent></Card>
      <UltimaSalida servicio={servicio} />
    </div>
    <Card><CardHeader><CardTitle>Cargos de venta</CardTitle></CardHeader><CardContent className="space-y-2">
      {servicio.ventas.map((v, i) => <div key={`${v.descripcion}-${i}`} className="flex justify-between gap-3 border-b pb-2 last:border-0 tabular-nums">
        <span>{v.descripcion} · {v.cantidad} × {formatCurrency(v.precio_unitario, v.moneda)}</span><strong>{formatCurrency(v.total, v.moneda)}</strong></div>)}
    </CardContent></Card>
    {!servicio.fecha_salida_real && <SolicitarSalida servicio={servicio} />}
  </PortalPageShell>;
}

export default function PortalAlmacenajeDetalle() {
  const { id = "" } = useParams();
  const { data, isLoading, isError, refetch } = usePortalAlmacenajes(id);
  const servicio = data?.[0];
  useDocumentTitle(servicio ? `Almacenaje · ${servicio.expediente}` : "Almacenaje");
  if (isLoading) return <PortalPageShell><DetailSkeleton /></PortalPageShell>;
  if (isError) return <PortalPageShell title="Almacenaje" icon={<Warehouse className="size-6 text-accent" />}><ErrorStateInline title="No pudimos cargar el almacenaje" message="Reintenta para consultar la estadía." onRetry={() => void refetch()} /></PortalPageShell>;
  if (!servicio) return <PortalPageShell title="Almacenaje" icon={<Warehouse className="size-6 text-accent" />}><EmptyStateInline icon={Warehouse} message="Servicio no encontrado" hint="No tienes acceso a este almacenaje o ya no está disponible." /></PortalPageShell>;
  return <Contenido servicio={servicio} />;
}
