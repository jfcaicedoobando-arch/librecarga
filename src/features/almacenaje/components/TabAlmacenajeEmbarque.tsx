import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { hoyMx } from "@/lib/date/mx";
import { useAlmacenajeMutaciones, useAlmacenajeOperacion } from "../hooks/useAlmacenajeOperacion";
import type { OperacionAlmacenaje } from "../services/operacion";

type Acciones = ReturnType<typeof useAlmacenajeMutaciones>;
function Fecha({ label, valor }: { label: string; valor: string | null }) {
  return <div><span className="text-muted-foreground text-body-sm">{label}</span><p className="font-medium">{valor ? formatDate(valor) : "Pendiente"}</p></div>;
}

function Resumen({ datos, acciones }: { datos: OperacionAlmacenaje; acciones: Acciones }) {
  const [fecha, setFecha] = useState(hoyMx());
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const { servicio: s, tarifa, cargos: c } = datos;
  return <Card><CardHeader className="flex flex-row items-center justify-between gap-3">
    <CardTitle>Almacenaje · {tarifa?.proveedor ?? "Proveedor"}</CardTitle>
    <Badge variant={s.fecha_salida_real ? "success" : "outline"}>{s.fecha_salida_real ? "Salida confirmada" : s.fecha_ingreso_real ? "En almacén" : "Ingreso pendiente"}</Badge>
  </CardHeader><CardContent className="space-y-4">
    <div className="grid gap-4 md:grid-cols-4"><Fecha label="Ingreso estimado" valor={s.fecha_ingreso_estimada} />
      <Fecha label="Ingreso real" valor={s.fecha_ingreso_real} /><Fecha label="Salida estimada" valor={s.fecha_salida_estimada} />
      <Fecha label="Salida real" valor={s.fecha_salida_real} /></div>
    <p className="text-body-sm text-muted-foreground tabular-nums">{s.cantidad_unidades} {tarifa?.unidad ?? s.unidad_cobro}(s)
      {c && <> · {c.dias} día(s) · {c.periodos} periodo(s) de cobro {s.periodicidad.toLowerCase()}</>}</p>
    {!s.fecha_ingreso_real && <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
      <div className="grid gap-1.5"><Label htmlFor="fecha-ingreso-real">Fecha real de ingreso</Label>
        <DatePickerMx id="fecha-ingreso-real" value={fecha} max={hoyMx()} allowClear={false} disabled={acciones.ingreso.isPending} onInvalidChange={setFechaInvalida} onChange={(v) => setFecha(v)} /></div>
      <Button loading={acciones.ingreso.isPending} disabled={!fecha || fechaInvalida || acciones.ingreso.isPending} onClick={() => acciones.ingreso.mutate({ servicioId: s.id, fecha })}>Confirmar ingreso</Button>
    </div>}
  </CardContent></Card>;
}

function Salidas({ datos, acciones }: { datos: OperacionAlmacenaje; acciones: Acciones }) {
  const [fecha, setFecha] = useState(hoyMx());
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [rechazoId, setRechazoId] = useState<string | null>(null);
  const { servicio: s, salidas } = datos;
  const pendientes = salidas.filter((r) => r.estado === "solicitada");
  return <Card><CardHeader><CardTitle>Solicitudes de salida</CardTitle></CardHeader><CardContent className="space-y-3">
    {salidas.length === 0 && <EmptyStateInline message="El cliente aún no solicita una salida." />}
    {salidas.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
      <div><p className="font-medium">Salida solicitada: {formatDate(r.fecha_solicitada)}</p>
        {r.comentario && <p className="text-body-sm text-muted-foreground">{r.comentario}</p>}
        {r.motivo_rechazo && <p className="text-body-sm text-destructive">Motivo: {r.motivo_rechazo}</p>}</div>
      <Badge variant={r.estado === "confirmada" ? "success" : r.estado === "rechazada" ? "destructive" : "outline"}>{r.estado}</Badge>
    </div>)}
    {pendientes.length > 0 && !s.fecha_salida_real && <div className="space-y-3 rounded-md border border-primary/30 p-3">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="grid gap-1.5"><Label htmlFor="fecha-salida-real">Fecha real de salida</Label>
          <DatePickerMx id="fecha-salida-real" value={fecha} max={hoyMx()} min={s.fecha_ingreso_real ?? undefined} allowClear={false} disabled={acciones.salida.isPending} onInvalidChange={setFechaInvalida} onChange={(v) => setFecha(v)} /></div>
        <div className="grid gap-1.5"><Label htmlFor="motivo-rechazo-salida">Motivo si se rechaza</Label>
          <Input id="motivo-rechazo-salida" value={motivo} maxLength={500} disabled={acciones.salida.isPending} onChange={(e) => setMotivo(e.target.value)} /></div>
      </div>
      {pendientes.map((r) => <div key={r.id} className="flex flex-wrap gap-2">
        <Button loading={acciones.salida.isPending} disabled={!s.fecha_ingreso_real || !fecha || fechaInvalida || acciones.salida.isPending}
          onClick={() => acciones.salida.mutate({ salidaId: r.id, decision: "confirmada", fechaReal: fecha, motivo: "" })}>Confirmar salida del {formatDate(r.fecha_solicitada)}</Button>
        <Button variant="outline" disabled={motivo.trim().length < 5 || acciones.salida.isPending}
          onClick={() => setRechazoId(r.id)}>Rechazar solicitud</Button>
      </div>)}
    </div>}
    <ConfirmActionDialog
      open={rechazoId !== null}
      onOpenChange={(open) => { if (!open) setRechazoId(null); }}
      title="¿Rechazar solicitud de salida?"
      description="El cliente verá el motivo capturado en su portal."
      confirmLabel="Confirmar rechazo"
      variant="destructive"
      isPending={acciones.salida.isPending}
      confirmDisabled={motivo.trim().length < 5}
      onConfirm={() => {
        if (!rechazoId) return;
        acciones.salida.mutate(
          { salidaId: rechazoId, decision: "rechazada", fechaReal: null, motivo: motivo.trim() },
          { onSuccess: () => { setRechazoId(null); setMotivo(""); } },
        );
      }}
    />
  </CardContent></Card>;
}

function Cargos({ datos, acciones }: { datos: OperacionAlmacenaje; acciones: Acciones }) {
  const { servicio: s, cargos: c } = datos;
  if (!c) return <Card><CardContent className="pt-6" role="status">
    El cálculo de cargos está pendiente. Confirma las fechas reales de ingreso y salida para actualizarlo.
  </CardContent></Card>;
  return <Card><CardHeader><CardTitle>Cargos reales</CardTitle></CardHeader>
    <CardContent className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="font-medium tabular-nums">Costo: {formatCurrency(c.costo, c.moneda)} · Venta sin IVA: {formatCurrency(c.venta, c.moneda)}</p>
        <p className="text-body-sm text-muted-foreground">Se calcula con las fechas reales y la tarifa vinculada.</p></div>
      {s.cargos_confirmados_at ? <Badge variant="success">Cargos confirmados</Badge> : <Button
        loading={acciones.cargos.isPending}
        disabled={!s.fecha_ingreso_real || !s.fecha_salida_real || acciones.cargos.isPending}
        onClick={() => acciones.cargos.mutate(s.id)}>Confirmar cargos</Button>}
    </CardContent></Card>;
}

export function TabAlmacenajeEmbarque({ embarqueId }: { embarqueId: string }) {
  const consulta = useAlmacenajeOperacion(embarqueId);
  const acciones = useAlmacenajeMutaciones(embarqueId);
  if (consulta.isLoading) return <ListSkeleton />;
  if (consulta.isError) return <ErrorStateInline title="No pudimos cargar el almacenaje" message="Reintenta para consultar ingreso, salidas y cargos." onRetry={() => void consulta.refetch()} />;
  if (!consulta.data) return null;
  return <div className="space-y-4"><Resumen datos={consulta.data} acciones={acciones} />
    <Salidas datos={consulta.data} acciones={acciones} /><Cargos datos={consulta.data} acciones={acciones} /></div>;
}
