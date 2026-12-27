import { type ReactNode, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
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
import { ymMx } from "@/lib/date/mx";
import type { CuentaPdf } from "../domain/estadoPdf";
import { clavePropuesta, etiquetaEstado, partida, propuestas, type Bandeja, type Linea, type AccionBanco } from "../domain/evidencia";
import { useRevisionMes } from "../hooks/useRevisionMes";
import { AperturaBancaria } from "./ControlBanco";
import { PanelEstadoPdf } from "./PanelEstadoPdf";
import { RevisarEvidencia } from "./RevisarEvidencia";
import { TablaEvidencia } from "./TablaEvidencia";

const TODOS = "__todos__";
const ESTADOS = ["Pendiente", "Propuesta", "Aclaración", "Parcial", "Vinculada", "Histórica", "Revisar baja"];

type Captura = (linea: Linea, bloqueado: boolean) => ReactNode;

export function EvidenciaCuenta({ cuenta, permiso, recibido, datosCuenta, periodo, cambiarPeriodo, linea, captura }: {
  captura?: Captura;
  datosCuenta?: CuentaPdf; cuenta: string; permiso: boolean;
  recibido?: { cuenta: string; mes: string; revision: number };
  periodo?: string;
  cambiarPeriodo?: (mes: string) => void;
  linea?: string;
}) {
  if (!permiso) return null;
  return (
    <BandejaEvidencia
      key={cuenta + String(recibido?.revision)}
      cuenta={cuenta}
      datosCuenta={datosCuenta}
      periodo={periodo ?? (recibido?.cuenta === cuenta ? recibido.mes : undefined)}
      cambiarPeriodo={cambiarPeriodo}
      linea={linea} captura={captura}
    />
  );
}

export function BandejaEvidencia({ cuenta, periodo, datosCuenta, cambiarPeriodo, linea, captura }: {
  captura?: Captura;
  cuenta: string; periodo?: string; datosCuenta?: CuentaPdf;
  cambiarPeriodo?: (mes: string) => void;
  linea?: string;
}) {
  const periodoId = useId();
  const [periodoInvalido, setPeriodoInvalido] = useState(false);
  const mesActual = ymMx();
  const [mesLocal, setMesLocal] = useState(() => periodo ?? mesActual);
  const mes = cambiarPeriodo ? periodo ?? mesLocal : mesLocal;
  return (
    <Card className="my-4">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading>Estado bancario original</SectionHeading>
          <div className="flex max-w-full items-center gap-2">
            <Label htmlFor={periodoId}>Periodo</Label>
            <MonthPickerMx id={periodoId} value={mes} clearable={false} max={mesActual} calendarMax={mesActual}
              onInvalidChange={setPeriodoInvalido} onChange={cambiarPeriodo ?? setMesLocal} />
          </div>
        </div>
        {!periodoInvalido && mes && datosCuenta?.id === cuenta && (
          <PanelEstadoPdf key={datosCuenta.organization_id + cuenta + mes} cuenta={datosCuenta} mes={mes} />
        )}
        {!periodoInvalido && mes &&
          <RevisionMes key={`${cuenta}:${mes}:${linea ?? ""}`} cuenta={cuenta} mes={mes} lineaInicial={linea} captura={captura} />}
      </CardContent>
    </Card>
  );
}

const avisosExito: Record<AccionBanco, string> = {
  clasificar: "Clasificación guardada.",
  confirmar: "Cruce bancario confirmado.",
  revertir: "Vínculo revertido.",
  traspasar: "Traspaso relacionado.",
  separar: "Traspaso separado.",
};

function AvisosRevision({ desactualizado, isError, completada, error, errorDescarga }: {
  desactualizado: boolean; isError: boolean; completada?: AccionBanco; error?: string; errorDescarga: boolean;
}) {
  return (
    <>
      {desactualizado && <p role="alert" className="text-body-sm text-destructive">Cambió una propuesta. Selecciona de nuevo las coincidencias.</p>}
      {isError && <p role="alert" className="text-body-sm text-destructive">No se confirmó la operación. {error}</p>}
      {completada && <p role="status" className="text-body-sm text-success">{avisosExito[completada]}</p>}
      {errorDescarga && <p role="alert" className="text-body-sm text-destructive">No se pudo descargar el original.</p>}
    </>
  );
}

function puedeConfirmarSeleccion(elegidas: number, marcados: number, cargando: boolean, guardando: boolean) {
  return elegidas > 0 && elegidas === marcados && !cargando && !guardando && elegidas <= 500;
}

function ResumenApertura({ datos }: { datos: Bandeja }) {
  const sinDiferencia = datos.aperturas?.length && datos.aperturas.every(item =>
    item.auxiliar === item.banco && item.alCorte == null);
  const apertura = <AperturaBancaria datos={datos} />;
  if (!sinDiferencia) return apertura;
  return (
    <details className="text-body-sm">
      <summary className="cursor-pointer py-2 font-medium">Apertura sin diferencia · Ver saldos y fechas</summary>
      {apertura}
    </details>
  );
}

function RevisionMes({ cuenta, mes, lineaInicial, captura }: { captura?: Captura; cuenta: string; mes: string; lineaInicial?: string }) {
  const filtroId = useId();
  const detalleId = useId();
  const enfocarDetalle = useCallback((nodo: HTMLElement | null) => {
    nodo?.focus({ preventScroll: true });
    nodo?.scrollIntoView?.({ block: "start" });
  }, []);
  const focoAlCerrar = useRef<string>(null);
  const { q, error, errorConsulta, seleccion, setSeleccion, filtro, setFiltro, marcados, marcar, descargar, accion } =
    useRevisionMes(cuenta, mes, lineaInicial);
  useLayoutEffect(() => {
    if (seleccion || !focoAlCerrar.current) return;
    document.getElementById(focoAlCerrar.current)?.focus();
    focoAlCerrar.current = null;
  }, [seleccion]);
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
  const activa = visible.find((x) => x.linea.id === seleccion && x.linea.fecha.startsWith(`${mes}-`));
  const porAplicar = filas.filter(x => x.pendiente > 0 && x.estado !== "Histórica").length;
  const elegidas = visible.flatMap((x) =>
    x.exacto && marcados.includes(clavePropuesta(x.linea, x.exacto))
      ? [partida(x.linea, x.exacto, x.pendiente / 100, "Referencia, fecha, cuenta e importe verificados")]
      : [],
  );
  return (
    <>
      <ResumenApertura datos={q.data} />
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
        <span className="pb-2 text-body-sm font-medium">Por aplicar al PDF del mes · {porAplicar} de {filas.length}</span>
        <Button variant="outline" size="sm" disabled={accion.isPending || !visible.some(x => x.exacto)}
          onClick={() => marcar(visible.flatMap((x) => (x.exacto ? [clavePropuesta(x.linea, x.exacto)] : [])).slice(0, 500))}>
          Seleccionar exactas
        </Button>
        <Button size="sm" loading={accion.isPending} className="tabular-nums"
          disabled={!puedeConfirmarSeleccion(elegidas.length, marcados.length, q.isFetching, accion.isPending)}
          onClick={() => accion.mutate({ tipo: "confirmar", datos: { partidas: elegidas } })}>
          Confirmar selección ({elegidas.length})
        </Button>
      </div>
      <AvisosRevision
        desactualizado={elegidas.length !== marcados.length} isError={accion.isError}
        completada={accion.isSuccess ? accion.variables?.tipo : undefined}
        error={error} errorDescarga={descargar.isError}
      />
      <TablaEvidencia filas={visible} moneda={moneda} corte={q.data.corte} marcados={marcados}
        resetKey={`${cuenta}:${mes}:${filtro}`} marcar={marcar} setSeleccion={(id) => { if (!accion.isPending) accion.reset(); setSeleccion(id); }} seleccion={activa?.linea.id} detalleId={detalleId} />
      {activa && (
        <section key={activa.linea.id} id={detalleId} ref={enfocarDetalle} tabIndex={-1}
          aria-label="Detalle de la línea bancaria" className="min-w-0 space-y-2 scroll-mt-20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" size="sm" className="h-auto min-h-11 max-w-full whitespace-normal py-2"
              loading={descargar.isPending} disabled={descargar.isPending} onClick={() => descargar.mutate(activa.linea)}>
              Descargar original
            </Button>
            <Button variant="ghost" size="sm" className="min-h-11" onClick={() => {
              focoAlCerrar.current = `${detalleId}-${activa.linea.id}`;
              if (!accion.isPending) accion.reset();
              setSeleccion("");
            }}>Cerrar detalle</Button>
          </div>
          <RevisarEvidencia
            key={activa.linea.id + activa.linea.versionLinea} cuenta={cuenta} linea={activa.linea} datos={q.data}
            captura={captura?.(activa.linea, accion.isPending || q.isFetching)}
            ocupado={accion.isPending || q.isFetching}
            enviar={async (tipo, datos) => { try { await accion.mutateAsync({ tipo, datos }); return true; } catch { return false; } }}
          />
        </section>
      )}
    </>
  );
}
