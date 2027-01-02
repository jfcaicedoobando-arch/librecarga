import { useMemo, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { useNavegacionBancaria } from "../../hooks/useNavegacionBancaria";
import { Button } from "@/components/ui/button";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { usePilotoBancario } from "@/hooks/shared/usePilotoBancario";
import { revisaBanco } from "@/lib/conciliacion2027";
import { EvidenciaCuenta } from "../../components/BandejaEvidencia";
import type { CierrePdf } from "../../hooks/useCierrePdf";
import { SolicitudesMcp } from "../../components/mcp/SolicitudesMcp";
import { EncabezadoConciliacion } from "./EncabezadoConciliacion";
import { useCuentasBancarias, useConciliarPago, useSaldosCuentas } from "@/features/tesoreria/hooks";
import { useAutoConciliarExactos } from "@/features/tesoreria/hooks/useAutoConciliarExactos";
import { admiteAsociacion } from "../../domain/alcanceConciliacion";
import { AsociacionPagos, CargosDirectosLista, ResumenConciliacionCards } from "@/features/tesoreria/components/ResumenConciliacionCards";
import { PanelConciliacionMovimiento } from "@/features/tesoreria/components/PanelConciliacionMovimiento";
import { PageContainer } from "@/components/shared/PageContainer";
import { VirtualDataTable } from "@/components/shared/VirtualDataTable";
import { crearMovimientoColumns } from "./movimientoColumns";
import { DetallePagoSheet } from "@/features/tesoreria/components/DetallePagoSheet";
import { CapturaManual, CapturaDesdeLinea } from "./CapturaManual";
import { resto } from "../../domain/evidencia";
import { useVinculosPdfPorMovimiento } from "../../hooks/useVinculosPdfPorMovimiento";
import { ConciliacionToolbar, FiltroEstadoAuxiliar } from "./ConciliacionToolbar";
import { auxiliarVacio } from "@/features/tesoreria/domain/conciliacionPago";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useAlcanceAuxiliar } from "../../hooks/useAlcanceAuxiliar";
import { AlcanceAuxiliar } from "./AlcanceAuxiliar";
import { useImportarEstadoCuenta } from "@/features/tesoreria/hooks/useImportarEstadoCuenta";
import { ImportacionRevisionDialog } from "@/features/tesoreria/components/ImportacionRevisionDialog";
import { resolverCuenta, useCuentaConciliacion } from "@/features/tesoreria/hooks/useCuentaConciliacion";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { ConciliacionMovimientosMobile } from "./ConciliacionMovimientosMobile";

const puedeCapturar = <T,>(cuenta: T, permiso: boolean) => permiso ? cuenta : undefined;
const permitePdf = (piloto: boolean | null, role: Parameters<typeof revisaBanco>[0]) => piloto === true && revisaBanco(role);
const idsParaEvidencia = (puede: boolean, movs: { id: string }[]) => puede ? movs.map(m => m.id) : [];
const cantidad = (n: number) => n === 1 ? "1 movimiento" : `${n} movimientos`;
function ErrorEvidencia({ pdf }: { pdf: ReturnType<typeof useVinculosPdfPorMovimiento> }) {
  if (!pdf.isError) return null;
  return (
    <p role="alert" className="text-body-sm text-destructive">Evidencia bancaria no disponible.
      <Button variant="link" size="sm" onClick={() => void pdf.refetch()}>Reintentar</Button>
    </p>
  );
}
const opcionesPeriodo = (apertura?: string | null, conPdf?: boolean, cambiar?: (mes: string) => void) => ({
  apertura: apertura ?? undefined, cambiarMes: conPdf ? undefined : cambiar,
});
const vinculoSeleccionado = (pdf: ReturnType<typeof useVinculosPdfPorMovimiento>, m: { id: string } | null) =>
  m ? pdf.data?.get(m.id) : undefined;

function saldoCuenta(consulta: ReturnType<typeof useSaldosCuentas>, cuenta: string) {
  return consulta.isError ? undefined : consulta.data?.find(s => s.id === cuenta)?.saldo;
}

export function ConciliacionCuenta({ cuentaId: cuentaSolicitada, cambiarCuenta, periodo, cambiarPeriodo, linea, cambiarLinea }: {
  cuentaId: string; cambiarCuenta: (id: string) => void;
  periodo: string; cambiarPeriodo?: (mes: string) => void; linea?: string;
  cambiarLinea?: (id: string) => void;
}) {
  const mobile = useIsMobile();
  const consultaCuentas = useCuentasBancarias();
  const { cuentas, cuentaId, moneda, alias, mensajeSinCuenta, cuentasOcupadas } = resolverCuenta(consultaCuentas, cuentaSolicitada);
  const { canCapturarMovimientoBancario, role } = usePermissions();
  const navegacion = useNavegacionBancaria(cuentaId, periodo, linea, cambiarLinea);
  const [manualOpen, setManualOpen] = useState(false);
  const [cierrePdf, setCierrePdf] = useState<CierrePdf>();
  const actual = cuentas.find((c) => c.id === cuentaId);

  const apertura = actual?.fecha_saldo_inicial;
  const vista = useAlcanceAuxiliar(cuentaId, periodo, apertura);
  const { estado, filtrar: setEstado, resumen } = vista;
  const { data: movs = [], isLoading, isError: movsError, refetch: refetchMovs } = vista.filas;
  const saldos = useSaldosCuentas();
  const conciliarPago = useConciliarPago();
  const [intentoPiloto, verificarPiloto] = useState(0);
  const piloto = usePilotoBancario(intentoPiloto);
  const puedeRevisarPdf = permitePdf(piloto, role);
  const importacion = useImportarEstadoCuenta(cuentaId, piloto, cambiarPeriodo);
  const revision = useMemo(() => ({ cuenta: cuentaId, mes: periodo ?? "", movimientos: movs }), [cuentaId, periodo, movs]);
  const pdf = useVinculosPdfPorMovimiento(idsParaEvidencia(puedeRevisarPdf, movs), revision);
  const vinculos = pdf.data;
  const { movimientoSeleccionado, panelKey, seleccionarMovimiento, cerrarMovimiento, refPago, setRefPago } =
    useCuentaConciliacion(cuentaId, movs, JSON.stringify([estado, periodo, vista.alcance, vista.sentido]), movsError, vinculos);
  const columns = useMemo(() => crearMovimientoColumns(setRefPago, moneda, vinculos), [setRefPago, moneda, vinculos]);
  const directos = movs.filter(m => vinculos?.get(m.id)?.directo);
  const { isAutoConciliando, handleConciliarExactos } = useAutoConciliarExactos(movs, conciliarPago.mutateAsync, vinculos);

  const pendientesCount = movs.filter(admiteAsociacion).length - directos.length;

  return (
    <PageContainer finance width="wide">
      {navegacion.guardDialog}
      <EncabezadoConciliacion cuentaId={cuentaId} mes={periodo} />
      <ConciliacionToolbar
        cuentas={cuentas}
        cuentaId={cuentaId}
        cuentasLoading={consultaCuentas.isLoading}
        cuentasError={consultaCuentas.isError}
        reintentandoCuentas={consultaCuentas.isFetching}
        onRetryCuentas={() => void consultaCuentas.refetch()}
        onCuentaChange={id => navegacion.salir(() => cambiarCuenta(id))}
        filtro={{ estado, onEstadoChange: setEstado, enAuxiliar: puedeRevisarPdf && !!cuentaId }}
        pendientesCount={pendientesCount}
        pendientesCuenta={resumen.isError ? undefined : resumen.data?.pendientes}
        isAutoConciliando={isAutoConciliando}
        onConciliarExactos={handleConciliarExactos}
        onAbrirManual={() => setManualOpen(true)}
        fileRef={importacion.fileRef}
        onFile={importacion.handleFile}
        importando={importacion.importando}
        permisos={{ capturar: canCapturarMovimientoBancario, revisar: revisaBanco(role), piloto,
          onRetryPiloto: () => verificarPiloto((n) => n + 1) }}
      />

      {puedeRevisarPdf && <SolicitudesMcp cuenta={cuentaId} />}
      {cuentasOcupadas ? null : !cuentaId ? (
        <EmptyStateInline icon={FileSpreadsheet} message={mensajeSinCuenta} />
      ) : (
        <>
        <EvidenciaCuenta
          cuenta={cuentaId}
          datosCuenta={actual}
          onCierre={setCierrePdf}
          captura={(fila, bloqueado) => <CapturaDesdeLinea key={resto(fila)} cuenta={puedeCapturar(actual, canCapturarMovimientoBancario)}
            linea={fila} bloqueado={bloqueado} />}
          permiso={puedeRevisarPdf}
          recibido={importacion.recibido} periodo={periodo} cambiarPeriodo={cambiarPeriodo} linea={linea}
          navegacion={navegacion}
        />
        <ErrorEvidencia pdf={pdf} />
        <AsociacionPagos enTraspaso={navegacion.enTraspaso}>
        <AlcanceAuxiliar vista={vista} moneda={moneda} mes={periodo} {...opcionesPeriodo(apertura, puedeRevisarPdf, cambiarPeriodo)} />
        <ResumenConciliacionCards
          resumen={resumen.data} cuentaId={cuentaId}
          seleccion={vista}
          cierrePdf={cierrePdf}
          moneda={moneda}
          saldo={saldoCuenta(saldos, cuentaId)}
          actualizandoSaldo={saldos.isFetching}
          apertura={apertura}
          isLoading={resumen.isLoading}
          isError={resumen.isError}
          retrying={resumen.isFetching}
          onRetry={() => void resumen.refetch()}
        />
        {puedeRevisarPdf && <FiltroEstadoAuxiliar estado={estado} onEstadoChange={setEstado} />}
        <CargosDirectosLista directos={directos} moneda={moneda} />
        {mobile ? (
          <ConciliacionMovimientosMobile columns={columns} vinculos={vinculos} movimientos={movs} isLoading={isLoading}
            isError={movsError} onRetry={() => void refetchMovs()} seleccionado={movimientoSeleccionado}
            onSeleccionar={seleccionarMovimiento} onCerrar={cerrarMovimiento} onVerPago={setRefPago}
            moneda={moneda} alias={alias} mensajeVacio={auxiliarVacio(estado)} />
        ) : <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-1">
            <p className="px-1 text-body-sm text-muted-foreground">{cantidad(movs.length)} · {alias}</p>
            <VirtualDataTable
              columns={columns}
              data={movs}
              rowKey={(m) => m.id}
              onRowClick={seleccionarMovimiento}
              rowClassName={(m) => (movimientoSeleccionado?.id === m.id ? "bg-accent/10" : "")}
              isLoading={isLoading}
              isError={movsError}
              onRetry={() => void refetchMovs()}
              emptyMessage={auxiliarVacio(estado)}
              maxHeight={560}
            />
          </div>
          <div className="lg:col-span-1">
            <PanelConciliacionMovimiento
              key={panelKey}
              movimiento={movimientoSeleccionado}
              vinculo={vinculoSeleccionado(pdf, movimientoSeleccionado)}
              onClose={cerrarMovimiento}
              moneda={moneda}
            />
          </div>
        </div>}
        </AsociacionPagos>
        </>
      )}

      {manualOpen && canCapturarMovimientoBancario && <CapturaManual key={cuentaId} cuentas={cuentas}
        cerrar={() => setManualOpen(false)} inicial={{ cuentaBancariaId: cuentaId, tipo: "cargo" }} />}
      <ImportacionRevisionDialog revision={importacion.revision} confirmando={importacion.confirmando}
        onConfirm={() => void importacion.confirmarRevision()} onCancel={importacion.cancelarRevision} />

      {refPago ? (
        <DetallePagoSheet
          ref_pago={refPago}
          onOpenChange={(open) => { if (!open) setRefPago(null); }}
        />
      ) : null}
    </PageContainer>
  );
}
