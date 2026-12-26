import { useMemo, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { usePilotoBancario } from "@/hooks/shared/usePilotoBancario";
import { revisaBanco } from "@/lib/conciliacion2027";
import { EvidenciaCuenta } from "../../components/BandejaEvidencia";
import { SolicitudesMcp } from "../../components/mcp/SolicitudesMcp";
import { EncabezadoConciliacion } from "./EncabezadoConciliacion";
import type { MovimientoManualInput } from "@/features/tesoreria/domain/movimientoManual";
import { useCuentasBancarias, useMovimientos, useConciliarPago, useConciliacionResumen, useRegistrarMovimientoManual, useSaldosCuentas } from "@/features/tesoreria/hooks";
import { useAutoConciliarExactos } from "@/features/tesoreria/hooks/useAutoConciliarExactos";
import { ResumenConciliacionCards } from "@/features/tesoreria/components/ResumenConciliacionCards";
import { PanelConciliacionMovimiento } from "@/features/tesoreria/components/PanelConciliacionMovimiento";
import { PageContainer } from "@/components/shared/PageContainer";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { VirtualDataTable } from "@/components/shared/VirtualDataTable";
import { crearMovimientoColumns } from "./movimientoColumns";
import { DetallePagoSheet } from "@/features/tesoreria/components/DetallePagoSheet";
import { MovimientoManualDialog } from "./MovimientoManualDialog";
import { ConciliacionToolbar, FiltroEstadoAuxiliar } from "./ConciliacionToolbar";
import { auxiliarVacio } from "@/features/tesoreria/domain/conciliacionPago";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useFiltroUrl } from "@/hooks/shared/useFiltroUrl";
import { useImportarEstadoCuenta } from "@/features/tesoreria/hooks/useImportarEstadoCuenta";
import { usePayloadRequestId, scopeDePayload } from "@/lib/idempotency";
import { ImportacionRevisionDialog } from "@/features/tesoreria/components/ImportacionRevisionDialog";
import { useCuentaConciliacion } from "@/features/tesoreria/hooks/useCuentaConciliacion";
import { useIsMobile } from "@/hooks/shared/useIsMobile";
import { ConciliacionMovimientosMobile } from "./ConciliacionMovimientosMobile";

const ESTADOS_MOVIMIENTO = ["Pendiente", "Conciliado", "Ignorado", "todos"] as const;
export function ConciliacionCuenta({ cuentaId: cuentaSolicitada, cambiarCuenta, periodo, cambiarPeriodo, linea }: {
  cuentaId: string; cambiarCuenta: (id: string) => void;
  periodo?: string; cambiarPeriodo?: (mes: string) => void; linea?: string;
}) {
  const mobile = useIsMobile();
  const consultaCuentas = useCuentasBancarias();
  const { cuenta, movimientoSeleccionado, panelKey, seleccionarMovimiento, cerrarMovimiento, refPago, setRefPago } =
    useCuentaConciliacion(consultaCuentas, cuentaSolicitada);
  const { cuentas, cuentaId, moneda, alias, mensajeSinCuenta, cuentasOcupadas } = cuenta;
  const { canCapturarMovimientoBancario, role } = usePermissions();
  const [estado, setEstado] = useFiltroUrl<"Pendiente" | "Conciliado" | "Ignorado" | "todos">(
    "estado",
    ESTADOS_MOVIMIENTO,
    "Pendiente",
  );
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState<Partial<MovimientoManualInput>>({
    tipo: "cargo",
  });
  const claveManual = usePayloadRequestId();

  const { data: movs = [], isLoading, isError: movsError, refetch: refetchMovs } = useMovimientos(cuentaId ? { cuenta_bancaria_id: cuentaId, estado } : null);
  const resumen = useConciliacionResumen(cuentaId || null);
  const { data: saldos = [] } = useSaldosCuentas();
  const conciliarPago = useConciliarPago();
  const registrarManual = useRegistrarMovimientoManual();
  const [intentoPiloto, verificarPiloto] = useState(0);
  const piloto = usePilotoBancario(intentoPiloto);
  const puedeRevisarPdf = piloto === true && revisaBanco(role);
  const importacion = useImportarEstadoCuenta(cuentaId, piloto, cambiarPeriodo);
  const columns = useMemo(() => crearMovimientoColumns(setRefPago, moneda), [setRefPago, moneda]);
  const { isAutoConciliando, handleConciliarExactos } = useAutoConciliarExactos(movs, conciliarPago.mutateAsync);

  const abrirModalManual = () => {
    setManualForm({ cuentaBancariaId: cuentaId || undefined, fecha: undefined, concepto: "", referencia: "", tipo: "cargo", monto: undefined });
    claveManual.reset();
    setManualOpen(true);
  };

  const setManualField = <K extends keyof MovimientoManualInput>(key: K, value: MovimientoManualInput[K]) =>
    setManualForm((prev) => ({ ...prev, [key]: value }));

  const handleGuardarManual = () => {
    const { cuentaBancariaId, fecha, concepto, referencia, tipo, monto } = manualForm as MovimientoManualInput;
    registrarManual.mutate({
      cuentaBancariaId,
      fecha,
      concepto,
      referencia,
      cargo: tipo === "cargo" ? monto : 0,
      abono: tipo === "abono" ? monto : 0,
      claveIdempotencia: claveManual.get(scopeDePayload([cuentaBancariaId, fecha, concepto, tipo, monto])),
    }, {
      onSuccess: () => {
        claveManual.reset();
        setManualOpen(false);
      },
    });
  };

  const pendientesCount = movs.filter((m) => m.estado_conciliacion === "Pendiente").length;

  return (
    <PageContainer width="wide">
      <EncabezadoConciliacion cuentaId={cuentaId} mes={periodo} />
      <ConciliacionToolbar
        cuentas={cuentas}
        cuentaId={cuentaId}
        cuentasLoading={consultaCuentas.isLoading}
        cuentasError={consultaCuentas.isError}
        reintentandoCuentas={consultaCuentas.isFetching}
        onRetryCuentas={() => void consultaCuentas.refetch()}
        onCuentaChange={cambiarCuenta}
        estado={estado}
        onEstadoChange={setEstado}
        filtroEnAuxiliar={puedeRevisarPdf && !!cuentaId}
        pendientesCount={pendientesCount}
        pendientesCuenta={resumen.isError ? undefined : resumen.data?.pendientes}
        isAutoConciliando={isAutoConciliando}
        onConciliarExactos={handleConciliarExactos}
        onAbrirManual={abrirModalManual}
        fileRef={importacion.fileRef}
        onFile={importacion.handleFile}
        importando={importacion.importando}
        permisos={{ capturar: canCapturarMovimientoBancario, revisar: revisaBanco(role), piloto,
          onRetryPiloto: () => verificarPiloto((n) => n + 1) }}
      />

      {puedeRevisarPdf && <SolicitudesMcp cuenta={cuentaId} />}
      {cuentasOcupadas ? null : !cuentaId ? (
        <Card>
          <CardContent density="compact">
            <EmptyStateInline icon={FileSpreadsheet} message={mensajeSinCuenta} />
          </CardContent>
        </Card>
      ) : (
        <>
        <EvidenciaCuenta
          cuenta={cuentaId}
          datosCuenta={cuentas.find((c) => c.id === cuentaId)}
          permiso={puedeRevisarPdf}
          recibido={importacion.recibido} periodo={periodo} cambiarPeriodo={cambiarPeriodo} linea={linea}
        />
        <SectionHeading description="Resumen de todos los periodos de esta cuenta.">Auxiliar de la cuenta</SectionHeading>
        <ResumenConciliacionCards
          resumen={resumen.data}
          moneda={moneda}
          saldo={saldos.find((s) => s.id === cuentaId)?.saldo}
          isLoading={resumen.isLoading}
          isError={resumen.isError}
          retrying={resumen.isFetching}
          onRetry={() => void resumen.refetch()}
        />
        {puedeRevisarPdf && <FiltroEstadoAuxiliar estado={estado} onEstadoChange={setEstado} />}
        {mobile ? (
          <ConciliacionMovimientosMobile columns={columns} movimientos={movs} isLoading={isLoading}
            isError={movsError} onRetry={() => void refetchMovs()} seleccionado={movimientoSeleccionado}
            onSeleccionar={seleccionarMovimiento} onCerrar={cerrarMovimiento} onVerPago={setRefPago}
            moneda={moneda} alias={alias} mensajeVacio={auxiliarVacio(estado)} />
        ) : <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-1">
            <p className="px-1 text-body-sm text-muted-foreground">{movs.length} movimientos · {alias}</p>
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
              onClose={cerrarMovimiento}
              moneda={moneda}
            />
          </div>
        </div>}
        </>
      )}

      <MovimientoManualDialog
        open={manualOpen}
        onOpenChange={setManualOpen}
        cuentas={cuentas}
        manualForm={manualForm}
        setManualField={setManualField}
        onGuardar={handleGuardarManual}
        isPending={registrarManual.isPending}
      />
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
