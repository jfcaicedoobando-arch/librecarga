/**
 * Sub-componentes presentacionales del detalle de factura CxP.
 * v13.349.0: los KPIs viven ahora en `DocumentoKpiStrip`; este archivo
 * conserva la tabla de pagos.
 */
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { AlertTriangle, Wallet } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { HeaderWithTooltip } from "./DialogDetallePagosProveedor.parts";
import { PagoFila, PagoTarjeta, type PagoRow } from "./DialogDetallePagosProveedor.fila";
import { useCuentasBancarias, useVinculosPdfPorMovimiento } from "@/features/tesoreria";
import { etiquetaCuenta } from "@/features/anticipos-proveedor/domain/etiquetaCuenta";
import { useContenedorEstrecho } from "@/hooks/shared/useContenedorEstrecho";
import { useIsMobile } from "@/hooks/shared/useIsMobile";

import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead } from "@/components/shared/DetailTable";
interface PagosTableProps {
  pagos: PagoRow[];
  isLoading: boolean;
  isError: boolean;
  retrying: boolean;
  onRetry: () => void;
  canEdit: boolean;
  pilotoBancario?: boolean;
  onEliminarPago: (id: string) => void;
  onEditarPago?: (pago: PagoRow) => void;
}

/** Tabla de pagos aplicados a la factura de proveedor. */
export function PagosTable({ pagos, isLoading, isError, retrying, onRetry, ...acciones }: PagosTableProps) {
  if (isError) {
    return (
      <ErrorStateInline
        title="No pudimos cargar los pagos de esta factura"
        message="Reintenta para consultar los pagos registrados."
        onRetry={onRetry}
        retrying={retrying}
      />
    );
  }
  if (isLoading) return <ListSkeleton rows={3} />;
  if (pagos.length === 0) {
    return (
      <EmptyStateInline
        icon={Wallet}
        message="No hay pagos registrados para esta factura."
      />
    );
  }
  return <PagosList pagos={pagos} {...acciones} />;
}

function PagosList({ pagos, canEdit, pilotoBancario, onEliminarPago, onEditarPago }: Omit<
  PagosTableProps, "isLoading" | "isError" | "retrying" | "onRetry"
>) {
  const { medir, estrecho } = useContenedorEstrecho(940);
  const mobile = useIsMobile() || estrecho;
  const conCambio = pagos.some(p => p.moneda !== "MXN" ||
    (p.tipo_cambio_usd != null && Number(p.tipo_cambio_usd) !== 1) || Number(p.diferencia_cambiaria_mxn ?? 0) !== 0);
  const { data: cuentas = [] } = useCuentasBancarias(false);
  const ids = pilotoBancario ? pagos.flatMap(pago =>
    (pago.lote_id ? pago.pagos_proveedor_lote?.bbva_movimientos : pago.bbva_movimientos)
      ?.filter(m => !m.deleted_at).map(m => m.id) ?? []) : [];
  const { data: vinculosPdf, isFetching, isError } = useVinculosPdfPorMovimiento(ids);
  const PaginaPago = mobile ? PagoTarjeta : PagoFila;
  const filas = pagos.map(pago => {
    const cuenta = cuentas.find(c => c.id === pago.cuenta_bancaria_id);
    return <PaginaPago key={pago.id} pago={pago} canEdit={canEdit} pilotoBancario={pilotoBancario}
      conCambio={conCambio} verificando={isFetching} falloPdf={isError}
      cuentaActual={cuenta ? etiquetaCuenta(cuenta) : undefined} vinculosPdf={vinculosPdf}
      onEliminar={onEliminarPago} onEditar={onEditarPago} />;
  });
  const avisoPdf = isError && (
    <Alert variant="warning" className="mb-3">
      <AlertTriangle className="h-4 w-4" aria-hidden />
      <AlertDescription>
        No se pudo verificar el vínculo con el estado bancario PDF. Recarga los pagos para comprobarlo antes de modificarlos.
      </AlertDescription>
    </Alert>
  );
  if (mobile) {
    return (
      <div ref={medir}>
        {avisoPdf}
        <ul aria-label="Pagos de la factura" className="space-y-2">{filas}</ul>
      </div>
    );
  }
  return (
    <div ref={medir}>
      {avisoPdf}
      <div className="overflow-x-auto rounded-md border">
      <Table className="w-full min-w-[540px] text-body">
        <TableHeader className="bg-muted/40 text-label uppercase tracking-wider text-muted-foreground">
          <TableRow>
            <DetailTableHead>Fecha</DetailTableHead>
            <DetailTableHead>Método</DetailTableHead>
              <DetailTableHead className="text-right">Monto</DetailTableHead>
            {conCambio && <>
              <DetailTableHead className="text-right">
                <HeaderWithTooltip label="TC Pago" hint="Tipo de cambio USD→MXN registrado al momento de aplicar el pago." />
              </DetailTableHead>
              <DetailTableHead className="text-right">
                <HeaderWithTooltip label="Dif. Cambio" hint="Diferencia cambiaria en MXN (ganancia o pérdida) entre la tasa de la factura y la tasa del pago." />
              </DetailTableHead>
            </>}
            <DetailTableHead>Banco</DetailTableHead>
            <DetailTableHead className="w-12"><span className="sr-only">Acciones</span></DetailTableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-border">
          {filas}
        </TableBody>
      </Table>
      </div>
    </div>
  );
}
