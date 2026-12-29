import { type ReactNode, useId, useState, useSyncExternalStore } from "react";
import { AlertTriangle } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { CardSkeleton } from "@/components/shared/skeletons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { NavegacionBancaria } from "../hooks/useNavegacionBancaria";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { Label } from "@/components/ui/label";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { ymMx } from "@/lib/date/mx";
import type { CuentaPdf } from "../domain/estadoPdf";
import { clavePropuesta, type Linea } from "../domain/evidencia";
import { filtrarRevision, useRevisionBancaria, type ParametrosRevision } from "../hooks/useRevisionBancaria";
import type { AvisoCierre } from "../hooks/useCierrePdf";
import { AvisosRevision, ResumenApertura } from "./ResumenRevisionBancaria";
import { PanelEstadoPdf } from "./PanelEstadoPdf";
import { RevisarEvidencia } from "./RevisarEvidencia";
import { FiltrosEvidencia } from "./FiltrosEvidencia";
import { TablaEvidencia } from "./TablaEvidencia";

type Captura = (linea: Linea, bloqueado: boolean) => ReactNode;

export function EvidenciaCuenta({ cuenta, permiso, recibido, datosCuenta, periodo, cambiarPeriodo, linea, captura, onCierre, navegacion }: AvisoCierre & {
  navegacion?: NavegacionBancaria;
  captura?: Captura; datosCuenta?: CuentaPdf; cuenta: string; permiso: boolean;
  recibido?: { cuenta: string; mes: string; revision: number };
  periodo?: string;
  cambiarPeriodo?: (mes: string) => void; linea?: string;
}) {
  const generacion = useSyncExternalStore(subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration);
  if (!permiso) return null;
  return (
    <BandejaEvidencia
      key={JSON.stringify([cuenta, recibido?.revision, generacion])}
      navegacion={navegacion}
      cuenta={cuenta} datosCuenta={datosCuenta} onCierre={onCierre}
      periodo={periodo ?? (recibido?.cuenta === cuenta ? recibido.mes : undefined)}
      cambiarPeriodo={cambiarPeriodo}
      linea={linea} captura={captura}
    />
  );
}

export function BandejaEvidencia({ cuenta, periodo, datosCuenta, cambiarPeriodo, linea, captura, onCierre, navegacion }: AvisoCierre & {
  navegacion?: NavegacionBancaria;
  captura?: Captura; cuenta: string; periodo?: string; datosCuenta?: CuentaPdf;
  cambiarPeriodo?: (mes: string) => void;
  linea?: string;
}) {
  const periodoId = useId();
  const [periodoInvalido, setPeriodoInvalido] = useState(false);
  const mesActual = ymMx();
  const [mesLocal, setMesLocal] = useState(() => periodo ?? mesActual);
  const mes = cambiarPeriodo ? periodo ?? mesLocal : mesLocal;
  function elegirMes(valor: string) {
    const cambiar = cambiarPeriodo ?? setMesLocal;
    if (navegacion) navegacion.salir(() => cambiar(valor));
    else cambiar(valor);
  }
  return (
    <section className="lc-workspace space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading>Estado bancario original</SectionHeading>
          <div className="flex max-w-full items-center gap-2">
            <Label htmlFor={periodoId}>Periodo</Label>
            <MonthPickerMx id={periodoId} value={mes} clearable={false} max={mesActual} calendarMax={mesActual}
              onInvalidChange={setPeriodoInvalido} onChange={elegirMes} />
          </div>
        </div>
        {!periodoInvalido && mes && datosCuenta?.id === cuenta && (
          <details key={datosCuenta.organization_id + cuenta + mes} className="border-b pb-2">
            <summary className="cursor-pointer py-1 text-body-sm font-medium">Ver PDF, lectura, acuses y cargas</summary>
            <PanelEstadoPdf cuenta={datosCuenta} mes={mes} onCierre={onCierre} />
          </details>
        )}
        {!periodoInvalido && mes &&
          <RevisionMes key={`${cuenta}:${mes}`} cuenta={cuenta} mes={mes} lineaInicial={linea} captura={captura} navegacion={navegacion} />}
    </section>
  );
}

function puedeConfirmarSeleccion(elegidas: number, marcados: number, cargando: boolean, guardando: boolean) {
  return elegidas > 0 && elegidas === marcados && !cargando && !guardando && elegidas <= 500;
}

function RevisionMes(props: ParametrosRevision & { captura?: Captura }) {
  const { cuenta, mes, captura, navegacion } = props;
  const revision = useRevisionBancaria(props);
  const { q, error, errorConsulta, marcados, descargar, accion, seleccionar, detalleId, enfocarDetalle } = revision;
  if (q.isError) return (
    <ErrorStateInline
      message={`No se pudieron consultar los movimientos de esta cuenta. ${errorConsulta}`}
      onRetry={() => void q.refetch()}
      retrying={q.isFetching}
    />
  );
  if (!q.data) return <CardSkeleton lines={4} showHeader={false} />;
  const { moneda, corte } = q.data;
  const resultados = filtrarRevision(q.data, mes, revision);
  const { filas, activa, abierta, elegidas } = resultados;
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
      <AvisosRevision
        desactualizado={elegidas.length !== marcados.length} isError={accion.isError}
        completada={accion.isSuccess ? accion.variables?.tipo : undefined}
        error={error} errorDescarga={descargar.isError}
      />
      <div className="lc-split" data-lc-active={abierta}>
        <Resultados revision={revision} resultados={resultados} moneda={moneda} corte={corte} cuenta={cuenta} mes={mes} />
        {activa && (
          <section data-lc-detail="" key={activa.linea.id} id={detalleId} ref={enfocarDetalle} tabIndex={-1} hidden={!abierta}
            aria-label="Detalle de la línea bancaria" className="min-w-0 space-y-2 scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button variant="outline" size="sm" className="h-auto min-h-11 max-w-full whitespace-normal py-2"
                loading={descargar.isPending} disabled={descargar.isPending} onClick={() => descargar.mutate(activa.linea)}>
                Descargar original
              </Button>
              <Button variant="ghost" size="sm" className="min-h-11" onClick={() => seleccionar("")}>
                Cerrar detalle<span className="lc-back"> · Volver a movimientos</span>
              </Button>
            </div>
            <RevisarEvidencia
              key={activa.linea.id + activa.linea.versionLinea} cuenta={cuenta} linea={activa.linea} datos={q.data}
              captura={captura?.(activa.linea, accion.isPending || q.isFetching)}
              ocupado={accion.isPending || q.isFetching} editar={navegacion?.editar}
              enviar={async (tipo, datos) => {
                try { await accion.mutateAsync({ tipo, datos }); navegacion?.editar(false); return true; } catch { return false; }
              }}
            />
          </section>
        )}
      </div>
    </>
  );
}

function Resultados({ revision, resultados, moneda, corte, cuenta, mes }: {
  revision: ReturnType<typeof useRevisionBancaria>; resultados: ReturnType<typeof filtrarRevision>;
  moneda: string; corte?: string | null; cuenta: string; mes: string;
}) {
  const { q, seleccion, filtro, marcados, marcar, accion, seleccionar, filtroId, movil, expandir,
    mostrar, busqueda, setBusqueda, detalleId } = revision;
  const { filas, visible, enAclaracion, cambiarFiltro, activa, abierta, porAplicar, elegidas } = resultados;
  return (
    <div data-lc-list="" className="lc-ledger space-y-3">
      {movil && <Button type="button" variant="outline" aria-expanded={expandir}
        onClick={() => mostrar(!expandir)}>{expandir ? "Cerrar filtros" : "Filtros y selección"} · {visible.length} líneas</Button>}
      <div hidden={movil && !expandir} className="flex flex-wrap items-end gap-3">
        <FiltrosEvidencia id={filtroId} estado={filtro} cambiarEstado={cambiarFiltro}
          busqueda={busqueda} buscar={(valor) => { setBusqueda(valor); marcar([]); }} />
        <span role="status" className="pb-2 text-body-sm tabular-nums">{visible.length} {visible.length === 1 ? "línea" : "líneas"} · {moneda}</span>
        <span className="pb-2 text-body-sm font-medium">Por aplicar al PDF del mes · {porAplicar} de {filas.length}</span>
        <span className="pb-2 text-body-sm tabular-nums">Aclaraciones · {filas.filter(enAclaracion).length}</span>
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
      {seleccion && !activa && <p role="status">La línea no está disponible en esta cuenta y periodo.</p>}
      {activa && !abierta && <p role="status">El filtro oculta la línea seleccionada.{" "}
        <Button variant="link" size="sm" onClick={() => { setBusqueda(""); revision.setFiltro(""); marcar([]); }}>Mostrar línea</Button>
      </p>}
      {visible.length === 0 && filas.length > 0 ? (
        <div role="status" className="flex flex-wrap items-center justify-center gap-2 py-4 text-body-sm">
          Sin líneas con este filtro.
          <Button variant="outline" size="sm" onClick={() => {
            setBusqueda("");
            if (filtro) cambiarFiltro("");
            document.getElementById(filtroId)?.focus();
          }}>Limpiar filtro</Button>
        </div>
      ) : <TablaEvidencia filas={visible} moneda={moneda} corte={corte} marcados={marcados}
        resetKey={`${cuenta}:${mes}:${filtro}:${busqueda}`} marcar={marcar} setSeleccion={seleccionar} seleccion={activa?.linea.id} detalleId={detalleId} />}
    </div>
  );
}
