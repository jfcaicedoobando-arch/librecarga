import { useId, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { CardSkeleton } from "@/components/shared/skeletons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { todayLocalISO } from "@/lib/date/today";
import type { CuentaPdf } from "../domain/estadoPdf";
import { clavePropuesta, etiquetaEstado, partida, propuestas } from "../domain/evidencia";
import { useRevisionMes } from "../hooks/useRevisionMes";
import { AperturaBancaria } from "./ControlBanco";
import { PanelEstadoPdf } from "./PanelEstadoPdf";
import { RevisarEvidencia } from "./RevisarEvidencia";
import { TablaEvidencia } from "./TablaEvidencia";

const TODOS = "__todos__";
const ESTADOS = ["Pendiente", "Propuesta", "Aclaración", "Parcial", "Vinculada", "Histórica", "Revisar baja"];

export function EvidenciaCuenta({ cuenta, permiso, recibido, datosCuenta }: {
  datosCuenta?: CuentaPdf; cuenta: string; permiso: boolean;
  recibido?: { cuenta: string; mes: string; revision: number };
}) {
  if (!permiso) return null;
  return (
    <BandejaEvidencia
      key={cuenta + String(recibido?.revision)}
      cuenta={cuenta}
      datosCuenta={datosCuenta}
      periodo={recibido?.cuenta === cuenta ? recibido.mes : undefined}
    />
  );
}

export function BandejaEvidencia({ cuenta, periodo, datosCuenta }: {
  cuenta: string; periodo?: string; datosCuenta?: CuentaPdf;
}) {
  const periodoId = useId();
  const [periodoInvalido, setPeriodoInvalido] = useState(false);
  const [mes, setMes] = useState(() => {
    const parametro = new URLSearchParams(globalThis.location?.search).get("mes");
    return periodo ?? (parametro && /^\d{4}-(0[1-9]|1[0-2])$/.test(parametro) ? parametro : todayLocalISO().slice(0, 7));
  });
  return (
    <Card className="my-4">
      <CardContent className="space-y-3 p-4">
        <SectionHeading>Estado bancario original</SectionHeading>
        <p className="text-body-sm text-muted-foreground">
          Registrado indica que el movimiento existe en el auxiliar. Vinculado al banco requiere un cruce
          confirmado. Consulta en LibrePaq si el despacho lo verificó en contabilidad.
        </p>
        <div className="max-w-xs space-y-1">
          <Label htmlFor={periodoId}>Periodo</Label>
          <MonthPickerMx id={periodoId} value={mes} clearable={false} onInvalidChange={setPeriodoInvalido} onChange={setMes} />
        </div>
        {!periodoInvalido && mes && datosCuenta?.id === cuenta && (
          <PanelEstadoPdf key={datosCuenta.organization_id + cuenta + mes} cuenta={datosCuenta} mes={mes} />
        )}
        {!periodoInvalido && mes && <RevisionMes key={cuenta + mes} cuenta={cuenta} mes={mes} />}
      </CardContent>
    </Card>
  );
}

function AvisosRevision({ desactualizado, isError, isSuccess, error, errorDescarga }: {
  desactualizado: boolean; isError: boolean; isSuccess: boolean; error?: string; errorDescarga: boolean;
}) {
  return (
    <>
      {desactualizado && <p role="alert" className="text-body-sm text-destructive">Cambió una propuesta. Selecciona de nuevo las coincidencias.</p>}
      {isError && <p role="alert" className="text-body-sm text-destructive">No se confirmó la operación. {error}</p>}
      {isSuccess && <p role="status" className="text-body-sm text-success">Revisión guardada.</p>}
      {errorDescarga && <p role="alert" className="text-body-sm text-destructive">No se pudo descargar el original.</p>}
    </>
  );
}

function puedeConfirmarSeleccion(elegidas: number, marcados: number, cargando: boolean, guardando: boolean) {
  return elegidas > 0 && elegidas === marcados && !cargando && !guardando && elegidas <= 500;
}

function RevisionMes({ cuenta, mes }: { cuenta: string; mes: string }) {
  const filtroId = useId();
  const { q, error, errorConsulta, seleccion, setSeleccion, filtro, setFiltro, marcados, marcar, descargar, accion } = useRevisionMes(cuenta, mes);
  if (q.isError) return (
    <ErrorStateInline
      message={`No se pudieron consultar los movimientos de esta cuenta. ${errorConsulta}`}
      onRetry={() => void q.refetch()}
      retrying={q.isFetching}
    />
  );
  if (!q.data) return <CardSkeleton lines={4} showHeader={false} />;
  const { moneda } = q.data;
  const filas = propuestas(q.data);
  const visible = filas.filter((r) => !filtro || r.estado === filtro);
  const activa = visible.find((x) => x.linea.id === seleccion);
  const elegidas = visible.flatMap((x) =>
    x.exacto && marcados.includes(clavePropuesta(x.linea, x.exacto))
      ? [partida(x.linea, x.exacto, x.pendiente / 100, "Referencia, fecha, cuenta e importe verificados")]
      : [],
  );
  return (
    <>
      <AperturaBancaria datos={q.data} />
      {filas.some((x) => x.estado === "Revisar baja") && (
        <Alert variant="warning">
          <AlertTriangle className="size-4" aria-hidden />
          <AlertDescription>
            Hay vínculos con apuntes dados de baja. Filtra por «Revisar baja» y abre el detalle antes de dar
            por conciliado el periodo. El importe continúa reservado hasta que se revierta el vínculo.
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48 space-y-1">
          <Label htmlFor={filtroId}>Estado</Label>
          <Select value={filtro || TODOS} onValueChange={(v) => { setFiltro(v === TODOS ? "" : v); setSeleccion(""); marcar([]); }}>
            <SelectTrigger id={filtroId}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos</SelectItem>
              {ESTADOS.map((x) => <SelectItem key={x} value={x}>{etiquetaEstado(x)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <span className="pb-2 text-body-sm tabular-nums">{visible.length} {visible.length === 1 ? "línea" : "líneas"} · {q.data.moneda}</span>
        <Button variant="outline" size="sm" disabled={accion.isPending}
          onClick={() => marcar(visible.flatMap((x) => (x.exacto ? [clavePropuesta(x.linea, x.exacto)] : [])).slice(0, 500))}>
          Seleccionar exactas
        </Button>
        <Button size="sm" loading={accion.isPending}
          disabled={!puedeConfirmarSeleccion(elegidas.length, marcados.length, q.isFetching, accion.isPending)}
          onClick={() => accion.mutate({ tipo: "confirmar", datos: { partidas: elegidas } })}>
          Confirmar selección ({elegidas.length})
        </Button>
      </div>
      <AvisosRevision
        desactualizado={elegidas.length !== marcados.length}
        isError={accion.isError}
        isSuccess={accion.isSuccess}
        error={error}
        errorDescarga={descargar.isError}
      />
      <TablaEvidencia filas={visible} moneda={moneda} marcados={marcados} marcar={marcar} setSeleccion={setSeleccion} />
      {activa && (
        <Button variant="outline" size="sm" loading={descargar.isPending} disabled={descargar.isPending} onClick={() => descargar.mutate(activa.linea)}>
          Descargar original · {activa.linea.archivo}
        </Button>
      )}
      {activa && (
        <RevisarEvidencia
          key={activa.linea.id + activa.linea.versionLinea}
          cuenta={cuenta}
          linea={activa.linea}
          datos={q.data}
          ocupado={accion.isPending || q.isFetching}
          enviar={(tipo, datos) => accion.mutate({ tipo, datos })}
        />
      )}
    </>
  );
}
